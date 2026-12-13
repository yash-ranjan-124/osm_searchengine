import Fastify from 'fastify';
import type { Collection } from './contracts.ts';
import { readFile } from 'node:fs/promises';
import { InputError } from './catalog.ts';

const assets = new Map<string, [string, string]>([
  ['/', ['web/index.html', 'text/html']],
  ['/map.js', ['web/map.js', 'text/javascript']],
  ['/map.css', ['web/map.css', 'text/css']],
  ['/leaflet.js', ['node_modules/leaflet/dist/leaflet.js', 'text/javascript']],
  ['/leaflet.css', ['node_modules/leaflet/dist/leaflet.css', 'text/css']],
]);

export function server(find: (params: URLSearchParams) => Promise<Collection>) {
  const app = Fastify();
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
  for (const [path, [file, mime]] of assets)
    app.get(path, async (_, reply) =>
      reply.type(mime).send(await readFile(new URL('../' + file, import.meta.url))),
    );
  return app;
}
