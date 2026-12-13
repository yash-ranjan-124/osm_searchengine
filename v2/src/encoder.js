import { readFile } from 'node:fs/promises';
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/wasm';

// Model assets are pinned by package-lock. No remote inference or model fetch.
export async function miniLM() {
  const dir = new URL('../node_modules/@xcidos/genesis-memory-model/', import.meta.url);
  const json = JSON.parse(await readFile(new URL('tokenizer.json', dir), 'utf8'));
  json.padding = null;
  json.truncation = null;
  const tokenizer = new Tokenizer(json, {});
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(await readFile(new URL('onnx/model.onnx', dir)), {
    executionProviders: ['wasm'],
  });
  async function encode(text) {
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
  return { encode, version: 'minilm-l6-v2:c9745ed:mean:v1', close: () => session.release() };
}
