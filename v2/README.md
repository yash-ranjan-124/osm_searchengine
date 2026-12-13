# Open Place · Setup and imports

[Home](../README.md) · [API reference](../docs/api.md) · [Architecture](DESIGN.md) · [Operations](OPERATIONS.md) · [SDK](sdk/README.md)

Run all commands on this page from the **v2** directory. Use Node.js 24 and npm. The application runs TypeScript directly and uses Node's built-in SQLite driver.

## First run

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run demo
```

Open [Leaflet](http://127.0.0.1:3100/) or [MapLibre](http://127.0.0.1:3100/vector). Look for **6 of 6 results** on a new database. Run `npm run smoke` in a second terminal to test a running demo. Stop the server with Ctrl+C.

| Command | What changes |
| --- | --- |
| `npm run demo` | Upserts six sample places into source demo and starts the API |
| `npm start` | Opens the existing catalog without seeding data |
| `npm run import -- …` | Imports a local file and exits |
| `node examples/generate.js` | Regenerates the synthetic binary fixtures in examples |

By default, the catalog persists in `places.sqlite`. Set PLACES_DB to a different file for isolated experiments. Using the same source and ID replaces a record. Importing identical records under two different source names creates two distinct features.

## Custom Protobuf

The sample contains one [Batch message](examples/places.proto) with a repeated field named entries. The [mapping file](examples/places.json) tells the reader how to turn each entry into a searchable feature.

```sh
npm run import -- proto shops examples/places.pb examples/places.json
npm start
```

Open [records from shops](http://127.0.0.1:3100/v2/search?source=shops). A working import returns six records. Stop the service before changing CLI configuration.

```json
{
  "schema": "places.proto",
  "type": "example.Batch",
  "rows": "entries",
  "id": "uid",
  "name": "label",
  "lat": "north",
  "lon": "east",
  "properties": {
    "category": "category",
    "description": "details",
    "area": "attributes.area",
    "hours": "attributes.hours"
  }
}
```

| Mapping | How to adapt it |
| --- | --- |
| schema and type | Use a trusted .proto path relative to the mapping file and the fully qualified root message name |
| rows | Point to the repeated records field. Omit for a single record |
| id and name | Choose a stable string or safe integer ID and a non-empty display name |
| lat and lon | Map numeric WGS84 degrees. Optional scalar fields distinguish explicit zero from absent coordinates |
| geometryJson | Instead of lat and lon, point to a string containing a GeoJSON Point, LineString, Polygon or MultiPolygon geometry |
| properties | Map output names to approved fields. Nested paths use dots. Selected values are indexed and exposed through search |

The reader uses protobufjs lowerCamelCase names. A file holds one root message up to 16 MiB. Split larger batches before loading. A stream of length-delimited messages needs a separate reader. Coordinates are mandatory. Address-only data needs geocoding first.

### Follow one record

| Stage | Value for the bike shop |
| --- | --- |
| Input | uid = 06, label = Spoke Works, north = 13.0541, east = 80.2354 |
| Identity | shops:06 |
| Geometry | Point at [80.2354, 13.0541] |
| Searchable text | Name, category, description, area and hours |
| Result | [Search the shops source](http://127.0.0.1:3100/v2/search?source=shops&q=fix%20my%20bike&mode=semantic) |

## OSM snapshots

```sh
npm run import -- osm district examples/small.osm.pbf
```

The small reader handles named nodes and ways in sorted snapshots. Referenced nodes must be present before their ways. The example yields one point, a trail and a polygon. The reader uses simple closed-way classification rules and caches up to 250,000 nodes. For larger inputs or multipolygon relations, use the next adapter.

## Large extracts

The optional pyosmium adapter reads a complete snapshot twice and uses a temporary disk index for node coordinates. Reserve adequate space in TMPDIR. From a POSIX shell, set up an isolated Python environment outside the checkout.

```sh
python3 -m venv "$HOME/.venv-open-place"
export PYTHON="$HOME/.venv-open-place/bin/python"
"$PYTHON" -m pip install -r tools/requirements.txt
npm run import -- osm-large district examples/small.osm.pbf
npm run import -- osm-large areas examples/areas.osm
TEST_OSMIUM=1 npm test
```

The adapter handles named nodes, linear ways, selected area ways and multipolygon relations. It does not reconstruct routes or apply raw OSM replication diffs. Check the [source licence](https://www.openstreetmap.org/copyright) before distributing derived data.

## Change feeds

After importing the sample district, apply the [two-line example](examples/changes.ndjson).

```sh
npm run import -- changes district examples/changes.ndjson
```

The first line updates node/1. The second deletes way/6. The other district feature remains. Replay the feed in order to reach the same state.

| Import mode | Failure behaviour |
| --- | --- |
| proto and osm | One transaction per file. A failed record rolls back the file |
| osm-large and changes | Commits every 500 records. Completed chunks remain after a later failure |

Serialize jobs for each source. Include updated parent geometries when nodes move. Missing rows in a new snapshot do not trigger deletion. Use explicit delete records or load a new source and validate it before switching clients.

## PostgreSQL

For the container setup, see [Docker Compose](OPERATIONS.md#local-compose-deployment). For an existing database, install PostGIS, pgvector and pg_trgm on the server. Set DATABASE_URL to a database where the migration role can enable extensions.

```sh
npm run migrate
```

Switch DATABASE_URL to the runtime role with access to open_places before running `npm run demo`. This backend uses SQL for spatial filters, text ranking, trigram name matching and vector similarity. Switching databases does not copy existing records. Reimport your source files into the new database.

## Multilingual search

MiniLM is bundled with the default install. Hybrid mode expands selected phrases using [aliases.json](examples/aliases.json). To test raw multilingual retrieval, use semantic mode with the optional int8 multilingual E5 small model.

The following POSIX commands extract only model data from a third-party package. The runtime verifies both SHA-256 digests and adds query and passage prefixes. Use a fresh SQLite file for this comparison. Unset DATABASE_URL first if you previously used PostgreSQL.

```sh
mkdir -p models/e5
npm pack --ignore-scripts dsh-plugin-discover-model@0.1.0
tar -xzf dsh-plugin-discover-model-0.1.0.tgz -C models/e5 --strip-components=1 package/tokenizer.json package/model_quantized.onnx
export E5_DIR="$PWD/models/e5"
export PLACES_DB=multilingual.sqlite
npm run demo
```

In Leaflet, select **Semantic**. Try `dawai ki dukaan`, `மருந்தகம்` or `fix my bike`. See the [multilingual test cases](test/search.test.js) and [benchmark limits](OPERATIONS.md#checks-and-monitoring).

Reimport each dataset when changing models. Incompatible vectors are excluded from semantic ranking. Their text can still match keywords.

## Basemaps

The default view draws only imported data. Leaflet can optionally request public OSM street tiles. For a self-hosted street background, set XYZ_DIR to a trusted directory of licensed 256-pixel PNG tiles arranged as z/x/y.png. Both clients can use those files. Bring your own tiles and include any required attribution.

## Embed the engine

Save this example in the v2 directory as an .mjs file and run it with Node.js 24. The in-memory catalog disappears when closed.

```js
import { openCatalog } from './src/engine.js';

const catalog = await openCatalog({ path: ':memory:' });
try {
  await catalog.importFile('proto', 'shops', 'examples/places.pb', 'examples/places.json');
  const result = await catalog.search({ q: 'fix my bike', lon: 80.23, lat: 13.04, radius: 3000 });
  console.log(result.features.map(place => place.properties.name));
} finally {
  await catalog.close();
}
```

## Troubleshooting

| Symptom | First check |
| --- | --- |
| Startup reports a port conflict | Both versions default to 3100. Set PORT to 3101 for v2 |
| A blank map appears after npm start | Seed with npm run demo or verify that the CLI and API use the same database |
| Markers appear without streets | This is the offline default. Configure XYZ_DIR or opt in to the public background |
| The same business appears twice | Check the source prefix. A demo record and a shops record have separate identities |
| An import reports invalid geometry | Check optional field presence, lowerCamelCase paths and coordinate ranges |
| An optional test is skipped | Enable TEST_OSMIUM=1 or set E5_DIR to the verified model directory |
| Search misses a local-language phrase | Check the active model and reindex. Compare semantic and hybrid results |
