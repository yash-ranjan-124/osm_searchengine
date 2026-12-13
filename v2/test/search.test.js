import test from 'node:test';
import assert from 'node:assert/strict';
import { search, ingest } from '../src/catalog.ts';
import { eligible, filters } from '../src/filters.ts';
import { multilingual } from '../src/encoder.js';
import { mappedBatch } from '../src/readers.js';
import { sqlite } from '../src/storage.js';

test('radius and structured filters require explicit supporting fields', () => {
  const match = filters(
    new URLSearchParams({ lon: 80, lat: 13, radius: 100, category: 'Cafe', always: true, wifi: true }),
  );
  const properties = { category: 'cafe', opening_hours: '24/7', internet_access: 'wlan' };
  const point = { type: 'Point', coordinates: [80, 13] };
  assert.equal(eligible({ geometry: point, properties }, match), true);
  assert.equal(
    eligible({ geometry: point, properties: { ...properties, opening_hours: null } }, match),
    false,
  );
  assert.equal(
    eligible({ geometry: point, properties: { ...properties, internet_access: 'yes' } }, match),
    false,
  );
  assert.equal(eligible({ geometry: { ...point, coordinates: [80.1, 13] }, properties }, match), false);
  const polygon = {
    type: 'Polygon',
    coordinates: [
      [
        [79, 12],
        [81, 12],
        [81, 14],
        [79, 14],
        [79, 12],
      ],
    ],
  };
  assert.ok(eligible({ geometry: polygon, properties }, match));
  assert.ok(
    eligible(
      {
        geometry: {
          type: 'LineString',
          coordinates: [
            [80, 12],
            [80, 14],
          ],
        },
        properties,
      },
      match,
    ),
  );
  for (const q of ['lat=0', 'lon=0&lat=0&radius=-1', 'lon=0&lat=91&radius=1', 'wifi=1'])
    assert.throws(() => filters(new URLSearchParams(q)));
});
test('multilingual E5 ranks raw queries without aliases', { skip: !process.env.E5_DIR }, async (t) => {
  const model = await multilingual(process.env.E5_DIR);
  const db = sqlite(':memory:');
  t.after(async () => {
    db.close();
    await model.close();
  });
  await ingest('demo', mappedBatch('examples/places.pb', 'examples/places.json'), db, model);
  for (const [q, id] of [
    ['दवा की दुकान', '01'],
    ['மருந்தகம்', '01'],
    ['dawai ki dukaan', '01'],
    ['புத்தகக் கடை', '02'],
    ['साइकिल की मरम्मत', '06'],
    ['fix my bike', '06'],
  ]) {
    const data = await search(db, model, new URLSearchParams({ q, mode: 'semantic' }));
    assert.equal(data.features[0]?.id, 'demo:' + id, q);
  }
});
