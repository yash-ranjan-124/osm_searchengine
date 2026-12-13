import { tileService } from './tiles.js';
import aliases from '../examples/aliases.json' with { type: 'json' };
import { miniLM, multilingual } from './encoder.js';
import { ingest, search } from './catalog.ts';
import { postgres } from './postgres.ts';
import { sqlite } from './storage.js';
import { mappedBatch, osmExtract } from './readers.js';
import { server } from './server.ts';

import { largeOsm, changes, ingestChunks } from './streams.js';
const [cmd, format, source, file, mapping] = process.argv.slice(2);
const readers = { osm: osmExtract, proto: mappedBatch, 'osm-large': largeOsm, changes };
const db = process.env.DATABASE_URL
  ? postgres(process.env.DATABASE_URL)
  : sqlite(process.env.PLACES_DB ?? 'places.sqlite');
const encoder = process.env.E5_DIR ? await multilingual(process.env.E5_DIR) : await miniLM();
try {
  if (cmd === 'demo') {
    console.log(
      'Demo records:',
      await ingest('demo', mappedBatch('examples/places.pb', 'examples/places.json'), db, encoder),
    );
  } else if (cmd === 'import' && Object.hasOwn(readers, format) && source && file) {
    const records = readers[format](file, mapping);
    const load = ['changes', 'osm-large'].includes(format) ? ingestChunks : ingest;
    console.log('Records processed:', await load(source, records, db, encoder));
  } else if (cmd !== 'serve') {
    throw Error(
      'Usage: npm run import -- proto DATASET file.pb mapping.json | osm DATASET file.osm.pbf',
    );
  }
  if (cmd !== 'import') {
    const port = Number(process.env.PORT ?? 3100);
    const app = server((params) => search(db, encoder, params, aliases), tileService(db));
    console.log('Map:', await app.listen({ port, host: process.env.HOST ?? '127.0.0.1' }));
    await new Promise((resolve) => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
    await app.close();
  }
} finally {
  await db.close();
  await encoder.close();
}
