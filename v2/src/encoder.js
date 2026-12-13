import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/wasm';

// Model assets are pinned by package-lock. No remote inference or model fetch.
export async function miniLM() {
  const dir = new URL('../node_modules/@xcidos/genesis-memory-model/', import.meta.url);
  return localModel(
    await readFile(new URL('tokenizer.json', dir)),
    await readFile(new URL('onnx/model.onnx', dir)),
    false,
  );
}

export async function multilingual(dir) {
  async function checked(name, sha) {
    const data = await readFile(join(dir, name));
    if (createHash('sha256').update(data).digest('hex') !== sha)
      throw Error('Unexpected E5 asset ' + name);
    return data;
  }
  return localModel(
    await checked('tokenizer.json', '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39'),
    await checked(
      'model_quantized.onnx',
      'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193',
    ),
    true,
  );
}

async function localModel(tokenizerData, weights, e5) {
  const json = JSON.parse(tokenizerData);
  json.padding = null;
  json.truncation = null;
  const tokenizer = new Tokenizer(json, {});
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(weights, {
    executionProviders: ['wasm'],
  });
  async function encode(text, kind = 'passage') {
    if (e5) text = kind + ': ' + text;
    // Retain SEP on truncation. One unpadded sequence per inference.
    const { ids } = tokenizer.encode(text);
    if (ids.length > 256) ids.splice(255, ids.length - 256);
    const tensor = (values) =>
      new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length]);
    const input = {
      input_ids: tensor(ids),
      attention_mask: tensor(ids.map(() => 1)),
      token_type_ids: tensor(ids.map(() => 0)),
    };
    const result = await session.run(Object.fromEntries(session.inputNames.map((k) => [k, input[k]])));
    const { data, dims } = result[session.outputNames[0]];
    if (dims.at(-1) !== 384) throw Error('Unexpected embedding dimension');
    const vector = new Float32Array(384);
    // Mean pooling followed by L2 normalization cancels the sequence length.
    for (let i = 0; i < data.length; i++) vector[i % 384] += data[i];
    const norm = Math.hypot(...vector);
    if (!norm || !Number.isFinite(norm)) throw Error('Invalid embedding');
    return vector.map((x) => x / norm);
  }
  return {
    encode,
    threshold: e5 ? 0.8 : 0.25,
    version: e5 ? 'e5-small:f80102d3:mean:v1' : 'minilm-l6-v2:c9745ed:mean:v1',
    close: () => session.release(),
  };
}
