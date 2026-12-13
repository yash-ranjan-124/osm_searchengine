import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { ingest } from './catalog.ts';

async function* lines(input) {
  const rl = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      if (!line.trim()) continue;
      const item = JSON.parse(line);
      if (item.op !== undefined && item.op !== 'upsert' && item.op !== 'delete')
        throw Error('Unknown change operation');
      yield item;
    }
  } finally {
    rl.close();
  }
}

export function changes(path) {
  return lines(createReadStream(path));
}

export async function* largeOsm(path) {
  const script = fileURLToPath(new URL('../tools/extract.py', import.meta.url));
  const child = spawn(process.env.PYTHON ?? 'python3', [script, path], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const done = new Promise((resolve) => {
    child.once('error', resolve);
    child.once('close', (code) =>
      resolve(code === 0 ? null : Error('OSM extraction failed. Exit ' + code)),
    );
  });
  try {
    yield* lines(child.stdout);
    const err = await done;
    if (err) throw err;
  } finally {
    if (child.exitCode === null) child.kill();
    await done;
  }
}

// Bounded transactions. Replaying a stream is safe for stable source IDs.
export async function ingestChunks(source, records, writer, encoder, size = 500) {
  if (!Number.isSafeInteger(size) || size < 1 || size > 5000) throw Error('Invalid chunk size');
  let batch = [],
    count = 0;
  for await (const record of records) {
    batch.push(record);
    if (batch.length === size) {
      count += await ingest(source, batch, writer, encoder);
      batch = [];
    }
  }
  if (batch.length) count += await ingest(source, batch, writer, encoder);
  if (!count) throw Error('Empty import');
  return count;
}
