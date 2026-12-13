import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { InputError } from './catalog.js';

const assets = new Map([
  ['/', ['web/index.html', 'text/html']],
  ['/map.js', ['web/map.js', 'text/javascript']],
  ['/map.css', ['web/map.css', 'text/css']],
  ['/leaflet.js', ['node_modules/leaflet/dist/leaflet.js', 'text/javascript']],
  ['/leaflet.css', ['node_modules/leaflet/dist/leaflet.css', 'text/css']],
]);

export function server(find) {
  return createServer(async (req, res) => {
    const send = (status, type, data) => {
      res.writeHead(status, {
        'Content-Type': type + '; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(data);
    };
    try {
      if (req.method !== 'GET') return send(405, 'text/plain', 'GET only');
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');
      if (pathname === '/v2/search') {
        return send(200, 'application/geo+json', JSON.stringify(await find(searchParams)));
      }
      if (!assets.has(pathname)) return send(404, 'text/plain', 'Missing route');
      const [file, mime] = assets.get(pathname);
      send(200, mime, await readFile(new URL('../' + file, import.meta.url)));
    } catch (e) {
      if (e instanceof InputError) return send(400, 'text/plain', e.message);
      console.error(e);
      send(500, 'text/plain', 'Search unavailable');
    }
  });
}
