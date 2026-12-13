# Search and map API

[Home](../README.md) · [Set up a catalog](../v2/README.md) · [JavaScript client](../v2/sdk/README.md) · [Operations](../v2/OPERATIONS.md)

Run `npm run demo` from `v2/`. The examples assume the default SQLite catalog, MiniLM model and loopback port 3100. Imports run through the local CLI or Node.js engine. The HTTP service exposes read operations.

## Search

`GET /v2/search` returns `application/geo+json`. A blank query browses the catalog in feature ID order. Supply `source=demo` to isolate the sample data if you have added other datasets.

```sh
curl "http://127.0.0.1:3100/v2/search?q=fix%20my%20bike&source=demo&mode=semantic&limit=1"
```

The following response was captured from the sample catalog. Floating-point scores can vary across runtimes.

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "id": "demo:06",
      "geometry": {
        "type": "Point",
        "coordinates": [80.2354, 13.0541]
      },
      "properties": {
        "category": "Cycle repair",
        "description": "Bicycle servicing, puncture repairs and spare tyres",
        "area": "T. Nagar",
        "hours": "8am – 6pm",
        "name": "Spoke Works",
        "source": "demo"
      },
      "score": 0.4546
    }
  ],
  "matched": 1,
  "query": "fix my bike"
}
```

**matched** counts eligible matches before applying the limit. **query** is the effective query after any hybrid normalization and alias expansion. **score** appears on ranked features. Treat it as a ranking signal within a query. Different modes, storage backends and models use different scales.

### Parameters

| Key | Value | Behaviour |
| --- | --- | --- |
| `q` | Text, up to 256 characters | Defaults to browsing |
| `mode` | `keyword`, `semantic`, `hybrid` | Defaults to hybrid |
| `limit` | Integer 1–200 | Defaults to 30 |
| `source` | Exact dataset name | Restricts results to a single imported source |
| `bbox` | `west,south,east,north` in degrees | Intersects feature envelopes. Split dateline-crossing boxes into two requests |
| `lon`, `lat`, `radius` | WGS84 centre and metres | Supply all three. Radius must be positive and at most 20,000,000 |
| `category`, `area` | Text | Case-insensitive equality against mapped properties |
| `always` | `true` or `false` | True requires explicit 24/7 or 24 hours metadata |
| `wifi` | `true` or `false` | True requires explicit Wi-Fi evidence in wifi or internet_access |

All supplied geographic and business constraints apply together. A boolean value of false disables its filter. `always` checks around-the-clock service. It does not evaluate local schedules, holidays or live availability. Supply coordinates and business parameters explicitly, even when your query mentions them.

### Common requests

| Goal | Request |
| --- | --- |
| Browse the demo | [All demo places](http://127.0.0.1:3100/v2/search?source=demo) |
| Inspect one map window | [T. Nagar bounding box](http://127.0.0.1:3100/v2/search?source=demo&bbox=80.23,13.04,80.24,13.05) |
| Find a 24-hour pharmacy | [Two-kilometre search](http://127.0.0.1:3100/v2/search?source=demo&category=pharmacy&always=true&lon=80.2338&lat=13.0424&radius=2000) |
| Inspect a Hinglish alias | [Hybrid search](http://127.0.0.1:3100/v2/search?source=demo&mode=hybrid&q=dawai%20ki%20dukaan) |

### Handle errors

An empty result is HTTP 200 with an empty features array. Invalid search modes, limits, coordinate groups and boolean values return HTTP 400. The API returns HTTP 500 for unexpected failures. Check the status before parsing JSON.

```js
const url = new URL('/v2/search', location.origin);
url.search = new URLSearchParams({ q: 'coffee', limit: '5' });
const response = await fetch(url);
if (!response.ok) throw new Error(await response.text());
const collection = await response.json();
```

## Render the results

Pass the entire collection to either client. Both examples assume a same-origin server and a map that has finished initializing.

### Leaflet

```js
const results = L.geoJSON(collection, {
  onEachFeature(feature, layer) {
    const title = document.createElement('strong');
    title.textContent = feature.properties.name;
    layer.bindPopup(title);
  }
}).addTo(map);

if (results.getBounds().isValid()) {
  map.fitBounds(results.getBounds(), { maxZoom: 15 });
}
```

### MapLibre GL JS

```js
map.addSource('matches', { type: 'geojson', data: collection });
map.addLayer({
  id: 'matching-points',
  source: 'matches',
  type: 'circle',
  filter: ['==', ['geometry-type'], 'Point'],
  paint: { 'circle-radius': 7, 'circle-color': '#116c59' }
});

// For the next response, reuse the source.
// map.getSource('matches').setData(nextCollection);
```

See the [complete MapLibre client](../v2/web/vector.js) for lines, polygons, result labels and the background vector layer.

## Map endpoints

| GET route | What it serves |
| --- | --- |
| `/` | Leaflet search and mode comparison |
| `/vector` | MapLibre with radius and 24-hour controls |
| `/v2/map-config` | Whether a local street tile directory is configured |
| `/v2/tiles/{z}/{x}/{y}.pbf` | MVT layer named `places`. Zoom 0–18, up to 5,000 candidate features per tile before clipping, private cache for 30 seconds |
| `/v2/streets/{z}/{x}/{y}.png` | Local XYZ files when XYZ_DIR is set |
| `/healthz`, `/readyz`, `/metrics` | [Liveness, storage readiness and Prometheus metrics](../v2/OPERATIONS.md#checks-and-monitoring) |

**PBF has two different roles here.** An OSM PBF input contains OSM primitives and references. The map endpoint returns a clipped Mapbox Vector Tile for display. Use the original source files for reimports.

## Data visibility

Treat every mapped field as readable by users of this instance. Search returns mapped properties. Vector tiles expose feature key, name, category and source across the catalog. A source filter is a query preference, not an access control.

For private deployments, restrict both the API and the tile routes. Keep metrics internal. Use a trusted directory for street tiles. The optional public OSM background sends the visible map area to the tile provider. Review the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) and [OSM attribution requirements](https://www.openstreetmap.org/copyright).
