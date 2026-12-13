# Open Place · JavaScript client

[API reference](../../docs/api.md) · [Local engine](../README.md#embed-the-engine) · [Operations](../OPERATIONS.md)

Use the ESM client in Node.js or a browser with native fetch. TypeScript declarations ship with the package. The client makes HTTP requests to an existing Open Place instance.

## Install from source

From the repository root, run the following command.

```sh
npm pack ./v2/sdk
```

Install the resulting file in your own project. Replace the path with the location of your generated package.

```sh
npm install /path/to/yash-ranjan-124-open-place-client-0.1.0.tgz
```

If you are already working inside v2, import directly from `./sdk/index.js`. The client has no runtime package dependencies.

## Find a place

```js
import { OpenPlace } from '@yash-ranjan-124/open-place-client';

const client = new OpenPlace('http://127.0.0.1:3100');
const { features, matched } = await client.search('medicine', {
  mode: 'hybrid',
  source: 'demo',
  lat: 13.0424,
  lon: 80.2338,
  radius: 2000,
  limit: 10
});

console.log(matched, features.map(f => f.properties.name));
```

The radius uses metres. The response is a GeoJSON collection. For an empty query, use `client.search('', { source: 'demo' })` to browse.

## Cancel stale requests

```js
let pending;
async function updateResults(query, map) {
  pending?.abort();
  const current = pending = new AbortController();
  try {
    const data = await client.search(query, { signal: current.signal });
    if (pending === current) map.getSource('matches').setData(data);
  } catch (error) {
    if (!current.signal.aborted) throw error;
  }
}
```

This example expects the [MapLibre source named matches](../../docs/api.md#maplibre-gl-js) to exist. For a browser client, use a same-origin API or configure your own reverse proxy. Supply the base URL including the proxy path prefix. HTTP errors reject the promise with the status code. Run imports through the server-side CLI or local engine.
