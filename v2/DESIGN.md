# Inside Open Place

[Home](../README.md) · [Setup](README.md) · [API](../docs/api.md) · [Operations](OPERATIONS.md)

The unit of storage is a **feature** with a stable ID, a display name, geometry and approved properties. The same record supplies the map geometry and the text for retrieval. This keeps the client independent of the original binary format.

## Write path

```mermaid
flowchart TD
    PB["Protobuf batch"] --> R["Schema and mapping"]
    O["OSM snapshot"] --> W["Resolve node references"]
    D["NDJSON changes"] --> C{"Operation"}
    C -->|Upsert| V["Validate ID, name and geometry"]
    R --> V
    W --> V
    C -->|Delete| X["Delete source-scoped ID"]
    V --> U{"Unchanged record and model?"}
    U -->|Yes| K["Skip inference"]
    U -->|No| E["Encode name and selected properties"]
    E --> S[("Catalog transaction")]
    X --> S
```

### The identifier survives a reimport

The source prefix and trimmed local ID form the storage key. For example, `shops:06` and `demo:06` can coexist. Reimporting the same feature in the same dataset skips encoding when its text, feature and model version are unchanged. A changed coordinate also triggers an upsert.

| Stored value | Why it exists |
| --- | --- |
| Feature JSON | Preserve the original geometry and display fields for GeoJSON responses |
| Bounds or spatial geometry | Exclude candidates outside a requested region |
| Searchable text | Combine the name with the values of mapped properties |
| 384-dimensional vector | Compare a text query with a record using cosine similarity |
| Model version | Keep incompatible vectors out of the same similarity comparison |

The local readers check 2D coordinate ranges and polygon ring closure. PostgreSQL also applies geometry validity checks. Review the [reader limits](README.md#osm-snapshots) before importing large snapshots.

## Read path

```mermaid
sequenceDiagram
    participant M as Map client
    participant A as Fastify
    participant S as Search
    participant E as Encoder
    participant D as Catalog
    M->>A: GET /v2/search
    A->>S: Query and filters
    S->>S: Validate bounds and expand hybrid aliases
    opt Semantic or hybrid text
        S->>E: Encode query locally
        E-->>S: Query vector
    end
    alt SQLite
        S->>D: Source and envelope
        D-->>S: Candidate features
        S->>S: Apply filters and rank
    else PostgreSQL
        S->>D: Query plan and parameters
        D-->>S: Ranked features and total count
    end
    S-->>A: FeatureCollection
    A-->>M: GeoJSON
```

### Ranking decisions

| Mode | SQLite | PostgreSQL |
| --- | --- | --- |
| Keyword | Fraction of distinct query tokens present, with an exact-name bonus | Simple text search, trigram name similarity and an exact-name bonus |
| Semantic | Dot product of normalized compatible vectors | Cosine similarity using pgvector |
| Hybrid | Expand aliases, add lexical and vector scores for eligible rows | Expand aliases and sum qualifying text and vector scores by ID |

The default cosine cutoffs are 0.25 for MiniLM and 0.80 for E5. They are starting points for evaluation. Calibrate each model against relevant queries from your own domain. Backends can return different ordering for the same input.

Geographic constraints are hard filters. SQLite uses Turf for spherical distance. PostGIS uses ST_DWithin on geography in metres. A radius can include a polygon when its nearest edge is inside the radius, even if its centre lies farther away. A bounding box tests the geometry envelope. It can include a feature whose actual shape misses the box.

The PostgreSQL schema includes an HNSW index. The current threshold search computes a total match count, so the planner may still scan many eligible vectors. Inspect the actual query plan before making latency estimates.

## Map layers

```mermaid
flowchart TD
    DB[("Imported catalog")] --> T["Clip features for an XYZ tile"]
    DB --> Q["Rank matching features"]
    T --> V["MVT places layer"]
    Q --> G["GeoJSON results"]
    V --> M["MapLibre"]
    G --> M
    G --> L["Leaflet"]
    B["Optional local street PNGs"] --> M
    B --> L
```

MapLibre uses vector tiles for background context and GeoJSON for search highlights. Leaflet draws search results directly. The tile cap keeps payloads bounded by feature count. Tiles can omit features at low zoom. Use the search route for the query result set.

## Extension contracts

| Responsibility | Implementation | Extension rule |
| --- | --- | --- |
| Composition | [engine.js](src/engine.js) | Register readers here and choose a store and encoder once |
| Input adapters | [readers.js](src/readers.js), [streams.js](src/streams.js), [extract.py](tools/extract.py) | Emit normalized candidate records or scoped deletes |
| Domain | [catalog.ts](src/catalog.ts), [filters.ts](src/filters.ts) | Keep identity, geometry and eligibility rules independent of HTTP |
| Storage | [contracts.ts](src/contracts.ts), [storage.js](src/storage.js), [postgres.ts](src/postgres.ts) | Implement a transaction writer and either candidate iteration or SQL ranking |
| Inference | [encoder.js](src/encoder.js) | Use a unique model version, compatible query and passage encodings, and unit vectors |
| Transport | [server.ts](src/server.ts), [tiles.js](src/tiles.js) | Keep transport formatting separate from record decoding and scoring |

### Adding a reader

Suppose a city publishes charging stations as a stream of objects. A reader can translate its fields into the existing record contract.

```js
async function* stations(rows) {
  for await (const row of rows) {
    yield {
      id: row.stationId,
      name: row.displayName,
      geometry: { type: 'Point', coordinates: [row.longitude, row.latitude] },
      props: { category: 'EV charging', area: row.neighbourhood }
    };
  }
}
```

Wrap the upstream decoder, register the reader in the engine and use the chunked loader for large streams. Test missing coordinates, explicit zero, duplicate IDs, rollback and source isolation. See [the stream tests](test/stream.test.js).

### SOLID in practice

- **Single responsibility** keeps decoding, validation, inference, persistence and presentation in distinct modules.
- **Open/closed** lets a new source reuse the existing normalization and ranking logic.
- **Liskov substitution** requires every reader to preserve coordinate and identity semantics. Encoder changes require a compatible vector contract and a reimport.
- **Interface segregation** separates the writer transaction from read-side candidate or ranking operations.
- **Dependency inversion** keeps the catalog dependent on injected capabilities. The engine chooses the implementations.

## Migrating from v1

The [original snapshot](https://github.com/yash-ranjan-124/osm_searchengine/tree/75110c7fcc360be98927fbe2a3a3e630325ff1ae) contains a Pelias search pipeline, Elasticsearch queries and address-related services. Its [sample configuration](../sample_config/pelias.json) points to an OpenStreetMap importer absent from this checkout. The [historical notes](../docs/legacy.md) mention Justdial, but the original business schema and data were unavailable for parity tests.

1. Keep existing [v1 routes](../api/routes/v1.js) running. Give v2 a different port.
2. Import a small, authorized sample. Compare feature identity, geometry and search behaviour on known queries.
3. Move feature-search callers to the [v2 API](../docs/api.md). Keep structured addresses, autocomplete and reverse geocoding on v1 until separately supported.
4. Benchmark realistic data, test access policies and validate tile attribution. Roll back callers to the old endpoint if results regress.

## Further reading

[Protobuf encoding](https://protobuf.dev/programming-guides/encoding/) · [OSM PBF](https://wiki.openstreetmap.org/wiki/PBF_Format) · [Leaflet GeoJSON](https://leafletjs.com/examples/geojson/) · [MapLibre](https://maplibre.org/maplibre-gl-js/docs/examples/add-a-geojson-line/) · [PostGIS](https://postgis.net/docs/ST_DWithin.html) · [pgvector](https://github.com/pgvector/pgvector) · [MiniLM](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) · [Multilingual E5](https://huggingface.co/intfloat/multilingual-e5-small)
