import assert from 'node:assert/strict';
import { OpenPlace } from '../sdk/index.js';
const base = process.env.BASE_URL ?? 'http://127.0.0.1:3100';
for (const path of ['/readyz', '/healthz', '/metrics', '/vector', '/v2/tiles/0/0/0.pbf']) {
  const response = await fetch(base + path);
  assert.equal(response.status, 200, path);
  assert.ok((await response.arrayBuffer()).byteLength > 0, path);
}
const client = new OpenPlace(base);
const data = await client.search('fix my bike', { source: 'demo', mode: 'semantic', limit: 1 });
assert.equal(data.features[0]?.id, 'demo:06');
console.log('Service, metrics, vector tiles and semantic search passed');
