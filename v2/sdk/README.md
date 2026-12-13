# Open Place client

Use the ESM package with a running v2 API. No runtime dependencies. Supply the server base URL including any reverse proxy prefix.

```js
import { OpenPlace } from '@yash-ranjan-124/open-place-client';
const client = new OpenPlace('http://127.0.0.1:3100');
const geojson = await client.search('medicine', {
  mode: 'hybrid', lat: 13.0424, lon: 80.2338, radius: 2000, limit: 10
});
console.log(geojson.features.map(f => f.properties.name));
```

Radius uses metres. Pass a signal for cancellation. From a browser use a same-origin API or configure your proxy. Import jobs run locally on the server.
