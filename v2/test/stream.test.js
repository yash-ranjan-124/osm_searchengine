import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sqlite } from '../src/storage.js';
import { changes, largeOsm, ingestChunks } from '../src/streams.js';

test('bounded updates, replay, scoped deletion and rollback', async (t) => {
  const db = sqlite(':memory:');
  t.after(() => db.close());
  let calls = 0;
  const encoder = {
    version: 'test',
    encode: async () => {
      calls++;
      return new Float32Array([1]);
    },
  };
  const load = (source, rows) => ingestChunks(source, rows, db, encoder, 2);
  const row = { id: 'way/6', name: 'trail', geometry: { type: 'Point', coordinates: [80, 13] } };
  await load('a', [row]);
  await load('b', [row]);
  await load('a', changes('examples/changes.ndjson'));
  await load('a', changes('examples/changes.ndjson'));
  assert.equal(calls, 3);
  assert.deepEqual(
    [...db.candidates('a')].map((x) => x.feature.id),
    ['a:node/1'],
  );
  assert.equal([...db.candidates('b')].length, 1);
  await assert.rejects(load('b', [{ op: 'delete', id: 'way/6' }, {}]));
  assert.equal([...db.candidates('b')].length, 1);
});
test(
  'pyosmium resolves PBF and multipolygon relations on disk',
  { skip: !process.env.TEST_OSMIUM },
  async () => {
    const places = await Array.fromAsync(largeOsm('examples/small.osm.pbf'));
    assert.equal(places.length, 3);
    const [area] = await Array.fromAsync(largeOsm('examples/areas.osm'));
    assert.equal(area.id, 'relation/9');
    assert.equal(area.geometry.type, 'MultiPolygon');
  },
);
