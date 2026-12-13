import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenPlace } from '../sdk/index.js';
import { server } from '../src/server.ts';
import { openCatalog } from '../src/engine.js';

test('SDK runs import, search, readiness and low-cardinality metrics', async () => {
  const catalog = await openCatalog({ path: ':memory:' });
  const app = server(catalog.search, catalog.tile, catalog.ready);
  try {
    const base = await app.listen({ host: '127.0.0.1', port: 0 });
    await catalog.importFile('proto', 'sample', 'examples/places.pb', 'examples/places.json');
    const client = new OpenPlace(base);
    const hits = await client.search('fix my bike', { mode: 'semantic', bbox: [80, 13, 81, 14] });
    assert.equal(hits.features[0].id, 'sample:06');
    await assert.rejects(client.search('test', { limit: 300 }), /400/);
    for (const url of ['/healthz', '/readyz']) assert.equal((await app.inject(url)).statusCode, 200);
    const metrics = (await app.inject('/metrics')).body;
    assert.match(metrics, /open_place_request_duration_seconds_count/);
    assert.ok(!metrics.includes('bike'));
  } finally {
    await app.close();
    await catalog.close();
  }
});
test('database failure changes readiness, not liveness', async (t) => {
  const app = server(
    () => {},
    undefined,
    async () => {
      throw Error('unreachable');
    },
  );
  t.after(() => app.close());
  assert.equal((await app.inject('/readyz')).statusCode, 503);
  assert.equal((await app.inject('/healthz')).statusCode, 200);
});
