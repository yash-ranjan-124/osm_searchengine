import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { vector } from '@electric-sql/pglite-pgvector';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { repository } from '../src/postgres.ts';
import { ingest, search } from '../src/catalog.ts';
import { mappedBatch } from '../src/readers.js';
import { miniLM } from '../src/encoder.js';

test('PostGIS + pgvector integration', async (t) => {
  const pg = new PGlite({ extensions: { postgis, vector, pg_trgm } });
  t.after(() => pg.close());
  const migrate = await readFile('src/schema.sql', 'utf8');
  await pg.exec(migrate);
  await pg.exec(migrate);
  const db = repository(
    (s, v) => pg.query(s, v),
    (fn) => pg.transaction((tx) => fn((s, v) => tx.query(s, v))),
  );
  const model = await miniLM();
  t.after(() => model.close());
  const find = (p) => search(db, model, new URLSearchParams(p));
  const load = () =>
    ingest('local', mappedBatch('examples/places.pb', 'examples/places.json'), db, model);
  await load();
  await load();
  assert.equal((await db.tileFeatures([80.23, 13.04, 80.24, 13.05], 50)).length, 1);
  assert.equal((await find({})).matched, 6);
  assert.equal(
    (
      await find({
        lat: 13.0424,
        lon: 80.2338,
        radius: 200,
        always: true,
        category: 'pharmacy',
        area: 'T. Nagar',
      })
    ).matched,
    1,
  );
  assert.equal((await find({ wifi: true })).matched, 0);
  assert.equal((await find({ lat: 12, lon: 80, radius: 10, q: 'Lotus Pharmacy' })).matched, 0);
  assert.equal(
    (await find({ q: 'where can I buy medicine', mode: 'semantic' })).features[0].id,
    'local:01',
  );
  assert.equal((await find({ q: 'Filter House', mode: 'keyword' })).features[0].id, 'local:04');
  assert.equal((await find({ q: 'bicycle', source: 'local' })).features[0].id, 'local:06');
  assert.equal((await find({ bbox: '80.23,13.04,80.24,13.05' })).matched, 1);
  assert.equal((await find({ source: "' OR true --" })).matched, 0);
});
