import test from 'node:test';
import assert from 'node:assert/strict';
import { tileService } from '../src/tiles.js';
import { server } from '../src/server.ts';
import { sqlite } from '../src/storage.js';
import { ingest } from '../src/catalog.ts';
import { mappedBatch } from '../src/readers.js';

test('local XYZ route clips the catalog and exposes only display properties', async (t) => {
  const db = sqlite(':memory:');
  t.after(() => db.close());
  await ingest('demo', mappedBatch('examples/places.pb', 'examples/places.json'), db, {
    version: 'fake',
    encode: async () => new Float32Array([1]),
  });
  const app = server(() => {}, tileService(db));
  t.after(() => app.close());
  const res = await app.inject('/v2/tiles/0/0/0.pbf');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /vector-tile/);
  assert.ok(res.rawPayload.includes('Lotus Pharmacy'));
  assert.ok(!res.rawPayload.includes('Prescription'));
  assert.equal((await app.inject('/v2/tiles/4/0/0.pbf')).rawPayload.length, 0);
  assert.equal((await app.inject('/v2/tiles/3/8/0.pbf')).statusCode, 400);
  assert.equal((await app.inject('/v2/tiles/40/0/0.pbf')).statusCode, 400);
});
