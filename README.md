![Open Place. A search for “fix my bike” finds Spoke Works among six fictional places in Chennai.](docs/assets/open-place.svg)

<p align="center">
  <a href="#quick-start"><strong>Quick start</strong></a> ·
  <a href="#bring-your-own-data">Import data</a> ·
  <a href="docs/api.md">Search API</a> ·
  <a href="v2/sdk/README.md">JavaScript SDK</a> ·
  <a href="v2/DESIGN.md">Architecture</a> ·
  <a href="v2/OPERATIONS.md">Deploy</a>
</p>

**Open Place** turns Protobuf records and OpenStreetMap extracts into a searchable map. A bike shop can describe its work as *bicycle servicing and puncture repairs*. A customer can type **fix my bike** and still find it.

The default setup runs on Node.js 24 with SQLite and a local MiniLM model. You can search, generate vector tiles and display your data without a paid API key. The catalog stays on your server. Importing records makes no edits to public OpenStreetMap.

## Quick start

Install **Node.js 24** and Git. The first install downloads dependencies, including the model weights.

```sh
git clone https://github.com/yash-ranjan-124/osm_searchengine.git
cd osm_searchengine/v2
npm ci --ignore-scripts
npm run demo
```

Open [Leaflet](http://127.0.0.1:3100/) to compare search modes or [MapLibre](http://127.0.0.1:3100/vector) to explore local vector tiles. The demo loads six fictional places around Chennai. It works offline after installation. Street imagery is optional.

![MapLibre running locally with the six demo places, a search box, radius control and 24-hour filter.](docs/assets/maplibre.png)

### Try the same query two ways

In Leaflet, enter **where can I buy medicine** and switch between Keyword and Semantic. The shop describes its products as “prescription drugs” and “tablets”. That difference in wording is what the semantic model handles.

| Query | Mode | First result on the SQLite demo |
| --- | --- | --- |
| `where can I buy medicine` | Keyword | No match |
| `where can I buy medicine` | Semantic | Lotus Pharmacy |
| `fix my bike` | Semantic | Spoke Works |
| `dawai ki dukaan` | Hybrid | Lotus Pharmacy via the [alias dictionary](v2/examples/aliases.json) |

For cross-language search without a dictionary, [enable multilingual E5](v2/README.md#multilingual-search).

## Bring your own data

Run these commands from **v2**. Stop the demo with Ctrl+C first. Choose a stable dataset name, such as `shops` or `parks`. Each record keeps its identity across imports.

```sh
npm run import -- proto shops examples/places.pb examples/places.json
npm run import -- osm parks examples/small.osm.pbf
npm start
```

| Input | What to supply | Guide |
| --- | --- | --- |
| Custom Protobuf | Binary payload, schema and field mapping | [Map a schema](v2/README.md#custom-protobuf) |
| Small OSM PBF | Sorted, complete nodes and ways | [Read a snapshot](v2/README.md#osm-snapshots) |
| Larger region | Disk space and the optional pyosmium adapter | [Resolve ways and areas](v2/README.md#large-extracts) |
| Incremental changes | NDJSON upserts and explicit deletes | [Replay a change feed](v2/README.md#change-feeds) |

> [!TIP]
> Start with the [sample schema](v2/examples/places.proto) and [mapping](v2/examples/places.json). A custom Protobuf payload needs a schema to decode it and a mapping to identify the location. GeoJSON coordinates use **longitude first**.

## How the pieces fit

```mermaid
flowchart TD
    P["Protobuf + mapping"] --> N["Validate GeoJSON features"]
    O["OSM snapshot"] --> N
    N --> E["Encode searchable fields"]
    E --> DB[("SQLite or PostgreSQL")]
    Q["Query + filters"] --> S["Filter and rank"]
    DB --> S
    DB --> V["Local vector tiles"]
    S --> G["GeoJSON results"]
    G --> L["Leaflet"]
    G --> M["MapLibre"]
    G --> A["Your application"]
    V --> M
```

**The map and the search engine share a catalog.** MapLibre draws the background from vector tiles and highlights search results from GeoJSON. A different client can use the same API without importing the data again.

| Decision | Local setup | Optional alternative |
| --- | --- | --- |
| Store and rank | SQLite and in-process scoring | [PostGIS, pgvector and text indexes](v2/README.md#postgresql) |
| Understand a query | MiniLM and editable aliases | [Multilingual E5](v2/README.md#multilingual-search) |
| Draw the map | Leaflet or MapLibre, local data only | [Self-hosted street tiles](v2/README.md#basemaps) |
| Run the service | Node.js CLI | [Docker Compose](v2/OPERATIONS.md#local-compose-deployment) |

## Search from your application

With the demo running, try the following request in a second terminal. It searches within two kilometres of a coordinate and requires an explicit 24-hour pharmacy listing.

```sh
curl "http://127.0.0.1:3100/v2/search?q=medicine&source=demo&lon=80.2338&lat=13.0424&radius=2000&category=pharmacy&always=true"
```

The response is a GeoJSON `FeatureCollection`. The SDK exposes that same object. Run this example as an ES module from **v2**.

```js
import { OpenPlace } from './sdk/index.js';

const client = new OpenPlace('http://127.0.0.1:3100');
const result = await client.search('fix my bike', {
  source: 'demo', mode: 'semantic', limit: 1
});

for (const place of result.features) {
  console.log(place.properties.name, place.geometry.coordinates);
}
// Spoke Works [80.2354, 13.0541]
```

[Full response and query parameters](docs/api.md) · [Embed the importer](v2/README.md#embed-the-engine) · [Package the SDK](v2/sdk/README.md)

## Verify and operate

```sh
npm run check
npm test
npm run benchmark
```

The test suite exercises both storage paths. Optional cases require pyosmium and E5 weights. The benchmark uses six demo records, so measure your own data before sizing a deployment.

> [!IMPORTANT]
> Every user of an instance can see its imported sources. Keep the service on a trusted network until you add appropriate access controls. Review [data visibility](docs/api.md#data-visibility) before importing private records.

| If you want to… | Start here |
| --- | --- |
| Configure a new dataset or troubleshoot setup | [Setup and imports](v2/README.md) |
| Add a reader, storage adapter or model | [Architecture and extension contracts](v2/DESIGN.md) |
| Monitor the API or run a smoke test | [Operations](v2/OPERATIONS.md) |
| Understand the original Pelias installation | [Archived v1 notes](docs/legacy.md) |

The v2 application lives in [v2/](v2/). The root-level API, schema, importers and services belong to the original Pelias implementation. V2 focuses on search over imported features. Existing v1 geocoding clients should review the [migration notes](v2/DESIGN.md#migrating-from-v1).
