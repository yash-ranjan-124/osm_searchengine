import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { miniLM } from '../src/encoder.js';
import { ingest, normalize, search } from '../src/catalog.js';
import { sqlite } from '../src/storage.js';
import { mappedBatch, osmExtract } from '../src/readers.js';
import { server } from '../src/server.js';
import aliases from '../examples/aliases.json' with { type: 'json' };

const db = sqlite(':memory:');
let model;
const batch = () => mappedBatch('examples/places.pb', 'examples/places.json');
const find = (params) => search(db, model, new URLSearchParams(params), aliases);
before(async () => {
  model = await miniLM();
  await ingest('demo', batch(), db, model);
});
after(async () => {
  db.close();
  await model.close();
});

test('real Protobuf mapped with lon first and only configured fields', async () => {
  const { features, matched } = await find({ source: 'demo' });
  assert.equal(matched, 6);
  assert.deepEqual(features[0].geometry.coordinates, [80.2338, 13.0424]);
  assert.equal(features[0].properties.area, 'T. Nagar');
  assert.equal(features[0].properties.uid, undefined);
});
test('reimport is idempotent', async () => {
  await ingest('demo', batch(), db, model);
  assert.equal((await find({ source: 'demo' })).matched, 6);
});
test('coordinates must be present and finite, explicit zero works', () => {
  const point = (coords) =>
    normalize('a', { id: 0, name: 'X', geometry: { type: 'Point', coordinates: coords } });
  assert.doesNotThrow(() => point([0, 0]));
  for (const coords of [
    [1, 91],
    [181, 2],
    [0, NaN],
    [undefined, 12],
  ])
    assert.throws(() => point(coords));
});
test('one bad row rolls back earlier rows in the same batch', async () => {
  function* faulty() {
    for (const lon of [80, 190])
      yield { id: lon, name: 'Bad batch', geometry: { type: 'Point', coordinates: [lon, 13] } };
  }
  await assert.rejects(ingest('broken', faulty(), db, model), /Invalid geometry/);
  assert.equal((await find({ source: 'broken' })).matched, 0);
});
test('MiniLM semantic search works without a literal match', async () => {
  const q = 'where can I buy medicine';
  assert.equal((await find({ q, mode: 'keyword' })).matched, 0);
  const first = (await find({ q, mode: 'semantic' })).features[0];
  assert.equal(first.properties.name, 'Lotus Pharmacy');
  assert.ok(first.score > 0.25);
  assert.equal((await find({ q: 'fix my bike', mode: 'semantic' })).features[0].id, 'demo:06');
});
test('hybrid aliases are explicit and do not change semantic-only mode', async () => {
  const q = 'dawai ki dukaan';
  assert.equal((await find({ q })).features[0].id, 'demo:01');
  assert.equal((await find({ q, mode: 'semantic' })).query, q);
});
test('source, viewport and limit restrict results', async () => {
  assert.equal((await find({ source: 'demo', bbox: '80.23,13.04,80.24,13.05' })).matched, 1);
  assert.equal((await find({ q: 'pharmacy', source: 'missing' })).matched, 0);
  assert.equal((await find({ limit: 1 })).features.length, 1);
});
test('exact name outranks partial matches', async () => {
  assert.equal((await find({ q: 'Filter House' })).features[0].id, 'demo:04');
});
test('binary OSM PBF resolves named points, open ways and areas', async () => {
  await ingest('extract', osmExtract('examples/small.osm.pbf'), db, model);
  const data = await find({ source: 'extract' });
  assert.deepEqual(
    data.features.map((f) => f.geometry.type),
    ['Point', 'Polygon', 'LineString'],
  );
  assert.equal(data.features[1].geometry.coordinates[0].length, 4);
});
test('loopback HTTP returns GeoJSON and rejects invalid filters', async (t) => {
  const app = server(find).listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const url = 'http://127.0.0.1:' + app.address().port + '/v2/search?';
  const res = await fetch(url + 'q=fix+my+bike&source=demo');
  assert.match(res.headers.get('content-type'), /geo\+json/);
  assert.equal((await res.json()).features[0].id, 'demo:06');
  for (const filter of ['bbox=0,,1,1', 'bbox=2,0,1,1', 'limit=201', 'mode=nope']) {
    assert.equal((await fetch(url + filter)).status, 400);
  }
});
