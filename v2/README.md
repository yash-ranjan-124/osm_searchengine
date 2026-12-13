# Open Place v2 · self-hosted geospatial search

Ek hi dataset ko search karke Leaflet ya kisi GeoJSON client par dikhao. Ye standalone Node.js pilot hai. Existing Pelias service ka migration plan [DESIGN.md](DESIGN.md) mein hai.

## Quick start

Node.js 24 aur npm chahiye. Repository ke v2 folder mein ye commands chalao.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run demo
```

[Local map](http://127.0.0.1:3100) kholo. First install mein npm se dependencies aur MiniLM weights aate hain. Uske baad inference aur default map view offline chalte hain. Port 3100 legacy service bhi use karti hai. Saath chalane ke liye PORT environment variable ko 3101 set karo.

- **Demo** mein Chennai ke aas-paas 6 fictional places hain. Examples ko real business listings mat samajhna.
- **Map** default mein local coordinate grid par results dikhata hai. OSM streets toggle on karne par public tile server ko browser se visible area ke requests jaate hain. Query aur embeddings local rehte hain. Local PNG basemap ke liye XYZ_DIR set karo. [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/) follow karo.
- **Within view** select karo, phir pan/zoom ke baad Search dabao. Reset se saare datasets ka first page milta hai. Result select karne par geometry aur metadata dikhega.
- **Keyword** exact whole tokens dekhta hai. **Semantic** raw query ke MiniLM vectors compare karta hai. **Hybrid** pehle editable examples/aliases.json apply karta hai, phir exact name, token overlap aur cosine score jodta hai. Score probability nahi hai. 0.25 cutoff ek demo heuristic hai.

| Query | Mode | Expected first result |
| --- | --- | --- |
| where can I buy medicine | Keyword | No match |
| where can I buy medicine | Semantic | Lotus Pharmacy |
| fix my bike | Semantic | Spoke Works |
| dawai ki dukaan | Hybrid | Lotus Pharmacy via explicit alias |

## Apna data kaise load karein

Ctrl+C se demo band karo. Naye dataset ke liye alag source key chuno. Demo se separate database chahiye to PLACES_DB environment variable set karo. Default file places.sqlite hai.

```sh
npm run import -- proto shops examples/places.pb examples/places.json
npm run import -- osm parks examples/small.osm.pbf
npm start
```

Sample binaries synthetic hain. Unhe regenerate karne ke liye `node examples/generate.js` chalao. Same dataset aur ID reimport karne par record replace hota hai. Naye snapshot se missing records automatically delete nahi hote. Ek failed import ki saari writes roll back hoti hain.

### Custom Protobuf

Apni trusted .proto file aur binary ke saath examples/places.json jaisi mapping banao.

| Mapping | Meaning |
| --- | --- |
| schema, type | Mapping ke relative .proto path aur fully qualified message name |
| rows | Repeated records ka path. Single record ho to is key ko hatao |
| id, name | Stable ID aur display name. Dotted nested paths allowed hain |
| lat, lon | Numeric WGS84 degrees. Lat/lon ko optional scalars rakho taaki zero preserve ho |
| geometryJson | Lat/lon ki jagah GeoJSON geometry string wala field. Point, LineString, Polygon aur MultiPolygon supported hain |
| properties | Output key se input field tak allowlist. Inki values searchable aur API par visible dono hain |

protobufjs default lowerCamelCase fields use karta hai. Raw batch mein ek root message chahiye, max 16 MiB. Length-delimited stream, arbitrary bytes, Mapbox vector tile, projected coordinates aur address-only records ke liye alag adapter chahiye. Files sirf trusted local CLI se load karo.

### OSM PBF

Small, sorted snapshots ke named nodes aur named ways supported hain. Nodes ways se pehle hone chahiye. Area rules limited hain. Closed way par area=yes, building, landuse ya leisure=park se polygon banta hai, area=no ka dhyan rakha gaya hai. Relations aur unnamed features index nahi hote. Coordinates cache ki limit 250,000 nodes hai. Is command ko India extract par mat chalao. Real OSM extracts ke liye [attribution and licence](https://www.openstreetmap.org/copyright) check karo.

## GeoJSON API

```sh
curl "http://127.0.0.1:3100/v2/search?q=fix%20my%20bike&mode=semantic&limit=3"
curl "http://127.0.0.1:3100/v2/search?source=shops&bbox=80.23,13.04,80.24,13.05"
```

GET response ek FeatureCollection hai. Har feature ki id dataset:localID hai. Geometry coordinates [longitude, latitude] hote hain. Optional bbox ka order west,south,east,north hai. Bounding envelopes intersect hone par candidate milta hai. Ye exact polygon intersection ya radius search nahi hai. Dateline-crossing boxes supported nahi hain. Limit default 30, max 200 hai. Blank q par browse mode milta hai.

### Same-origin MapLibre GL JS example

Apne MapLibre app mein style load hone ke baad run karo. Working browser example web/vector.js mein hai. Alag origin par reverse proxy ke through /v2/search expose karo.

```js
const response = await fetch('/v2/search?q=pharmacy');
if (!response.ok) throw new Error('Search unavailable');
const data = await response.json();
map.addSource('results', { type: 'geojson', data });
map.addLayer({
  id: 'places', type: 'circle', source: 'results',
  filter: ['==', ['geometry-type'], 'Point'],
  paint: { 'circle-radius': 7, 'circle-color': '#116c59' }
});
// Subsequent searches
// map.getSource('results').setData(nextCollection);
```

LineString ke liye line aur Polygon ke liye fill layer add karo. OpenStreetMap ke public database mein is app se koi edit nahi hota.

## PostgreSQL mode

Use Node 24 with native TypeScript support. From v2, run `npm run check` to check the TypeScript domain, Fastify API and PostgreSQL adapter. Without DATABASE_URL the same CLI uses SQLite.

Point DATABASE_URL at a dedicated PostgreSQL database with PostGIS, pgvector and pg_trgm packages available. Run these commands in that environment.

```sh
npm run migrate
npm run demo
```

The migration needs extension creation privileges. Use a separate role with table read/write access for the application. The PostgreSQL path evaluates spatial eligibility, text ranking and vector similarity in SQL. It returns exact matches above the similarity threshold with a total count. This exact scan can be expensive for broad queries. PostgreSQL keyword results also include trigram name matches. Tests execute SQL in embedded PostgreSQL via PGlite.

## Large extracts and change feeds

The optional Python adapter uses pyosmium to assemble named points, linear ways, selected area ways and multipolygon relations from complete sorted snapshots. It reads the snapshot twice and uses a temporary disk index. Allocate space for it in TMPDIR. Route relations, untagged primitives and raw replication diffs are outside this search catalog.

```sh
python3 -m pip install -r tools/requirements.txt
npm run import -- osm-large district examples/small.osm.pbf
npm run import -- changes district examples/changes.ndjson
TEST_OSMIUM=1 npm test
```

Use PYTHON to select the interpreter. For large exports and incremental feeds, supply one normalized JSON record per line with op=upsert or op=delete. Deletions require only the local id and are scoped to the specified dataset. Include changed parent geometries when node coordinates change. Serialize imports per source. The importer commits every 500 records, so earlier chunks remain if a later one fails. Replay the file in order after correcting the input. Identical records skip inference. A fresh snapshot will not implicitly remove missing records. Use explicit tombstones or import under a new source and switch clients after validation.

## Local multilingual model and business search

Use the optional multilingual E5 small int8 ONNX model for cross-language retrieval. The following example extracts only data files from a third-party model package. The runtime checks both SHA-256 digests and adds query and passage prefixes. Run from v2 in a POSIX shell.

```sh
mkdir -p models/e5
npm pack --ignore-scripts dsh-plugin-discover-model@0.1.0
tar -xzf dsh-plugin-discover-model-0.1.0.tgz -C models/e5 --strip-components=1 package/tokenizer.json package/model_quantized.onnx
export E5_DIR="$PWD/models/e5"
export PLACES_DB=multilingual.sqlite
npm run demo
```

Reimport all sources when switching models. Vectors from another model are excluded from semantic ranking. They can still match keywords. The E5 threshold of 0.80 is a starting point for evaluation. Use semantic mode to test raw queries without dictionary expansion.

```sh
curl "http://127.0.0.1:3100/v2/search?q=dawai+ki+dukaan&mode=semantic&lon=80.2338&lat=13.0424&radius=2000&always=true&category=pharmacy"
```

Radius is in metres. Supply all three parameters together. PostGIS uses geography and the SQLite demo uses Turf spherical calculations. Area and category are case-insensitive exact filters. Only explicit 24/7 or 24 hours values qualify for always=true. wifi=true requires a wifi field set to yes, true or wlan, or an internet_access field set to wlan. Missing evidence never passes either filter. These filters are API parameters. The engine does not infer opening hours or user coordinates from free text.

## Self-hosted maps

Open [/vector](http://127.0.0.1:3100/vector) for MapLibre or [the home page](http://127.0.0.1:3100/) for Leaflet. Both use the same search API. In MapLibre the grey background points, paths and areas come from local vector tiles. Green features are current search results. Pan before applying a radius to change the search centre.

- GET /v2/tiles/{z}/{x}/{y}.pbf returns the places layer in MVT format. Zoom 0–18, at most 5,000 features by ID per tile before clipping, 30 seconds of local browser caching. Tiles are a display sample. Query the search API for ranked records.
- To add your own street background, set XYZ_DIR to a trusted directory of licensed 256px XYZ PNG tiles laid out as z/x/y.png. Both maps load them locally. Bring your own basemap files and update attribution if your source requires it. There is no background download job.
- All imported sources are visible to users of this instance. Source filters control search results only. Use separate instances for separate audiences.

## SDK and operations

See [OPERATIONS.md](OPERATIONS.md) for Docker Compose, observability and benchmarking. Use the [client package](sdk/README.md) for an existing server. To embed the importer and search in a Node 24 application running from this source tree, use the local engine.

```js
import { openCatalog } from './src/engine.js';
const catalog = await openCatalog({ path: ':memory:' });
try {
  await catalog.importFile('proto', 'shops', 'examples/places.pb', 'examples/places.json');
  const data = await catalog.search({ q: 'fix my bike', radius: 3000, lat: 13.04, lon: 80.23 });
  console.log(data.features.map(f => f.properties.name));
} finally {
  await catalog.close();
}
```
