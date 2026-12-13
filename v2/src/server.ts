import client from '@prometheus-io/client';
import { join } from 'node:path';
import Fastify from 'fastify';
import type { Collection } from './contracts.ts';
import { readFile } from 'node:fs/promises';
import { InputError } from './catalog.ts';

const assets = new Map<string, [string, string]>([
  ['/vector', ['web/vector.html', 'text/html']],
  ['/vector.js', ['web/vector.js', 'text/javascript']],
  ['/maplibre.js', ['node_modules/maplibre-gl/dist/maplibre-gl.js', 'text/javascript']],
  ['/maplibre.css', ['node_modules/maplibre-gl/dist/maplibre-gl.css', 'text/css']],
  ['/', ['web/index.html', 'text/html']],
  ['/map.js', ['web/map.js', 'text/javascript']],
  ['/map.css', ['web/map.css', 'text/css']],
  ['/leaflet.js', ['node_modules/leaflet/dist/leaflet.js', 'text/javascript']],
  ['/leaflet.css', ['node_modules/leaflet/dist/leaflet.css', 'text/css']],
]);

export function server(
  find: (params: URLSearchParams) => Promise<Collection>,
  tile?: (z: number, x: number, y: number) => Promise<Buffer>,
  ready?: () => Promise<unknown> | unknown,
) {
  const app = Fastify();
  const registry = new client.Registry();
  const latency = new client.Histogram({
    name: 'open_place_request_duration_seconds',
    help: 'HTTP latency by route and response status',
    labelNames: ['route', 'status'],
    registers: [registry],
  });
  app.addHook('onResponse', async (req, reply) => {
    latency.observe(
      { route: req.routeOptions.url ?? 'unmatched', status: String(reply.statusCode) },
      reply.elapsedTime / 1000,
    );
  });
  app.get('/metrics', async (_, reply) =>
    reply.type(registry.contentType).send(await registry.metrics()),
  );
  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/readyz', async (_, reply) => {
    try {
      await ready?.();
      return { status: 'ready' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
  app.addHook('onSend', async (_, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    return payload;
  });
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof InputError) return reply.code(400).send(err.message);
    req.log.error(err);
    return reply.code(500).send('Search unavailable');
  });
  app.get('/v2/search', async (req, reply) => {
    const params = new URL(req.url, 'http://localhost').searchParams;
    return reply.type('application/geo+json').send(await find(params));
  });
  const xyz = process.env.XYZ_DIR;
  app.get('/v2/map-config', async () => ({ localStreets: !!xyz }));
  if (xyz)
    app.get<{ Params: { z: string; x: string; y: string } }>(
      '/v2/streets/:z/:x/:y.png',
      async (req, reply) => {
        const { z, x, y } = req.params;
        if (![z, x, y].every((v) => /^\d{1,7}$/.test(v)) || +z > 22 || +x >= 2 ** +z || +y >= 2 ** +z)
          throw new InputError('Invalid tile');
        try {
          return reply.type('image/png').send(await readFile(join(xyz, z, x, y + '.png')));
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'ENOENT') return reply.code(404).send();
          throw e;
        }
      },
    );
  if (tile)
    app.get<{ Params: { z: string; x: string; y: string } }>(
      '/v2/tiles/:z/:x/:y.pbf',
      async (req, reply) => {
        const { z, x, y } = req.params;
        if (![z, x, y].every((s) => /^\d{1,6}$/.test(s))) throw new InputError('Invalid tile');
        const data = await tile(+z, +x, +y);
        return reply
          .header('Cache-Control', 'private, max-age=30')
          .type('application/vnd.mapbox-vector-tile')
          .send(data);
      },
    );
  for (const [path, [file, mime]] of assets)
    app.get(path, async (_, reply) =>
      reply.type(mime).send(await readFile(new URL('../' + file, import.meta.url))),
    );
  return app;
}
