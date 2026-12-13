# Architecture review · osm_searchengine

[Reviewed snapshot 75110c7, 8 April 2018](https://github.com/yash-ranjan-124/osm_searchengine/tree/75110c7fcc360be98927fbe2a3a3e630325ff1ae). Review static tha. Original Elasticsearch cluster aur services run nahi kiye. V2 lives alongside the untouched legacy packages.

## Existing code se kya retain karein

| Evidence | Implication |
| --- | --- |
| README.md mein Justdial business search listed hai. Repository mein Justdial/JDBusiness name se dedicated implementation locate nahi hui | Real input contract aur sample records ke bina parity claim nahi kar sakte |
| sample_config/pelias.json lines 79–88 mein India PBF aur openstreetmap path hai. importers/ mein geonames, openaddresses, polylines, whosonfirst hain | Missing general importer ko restore ya replace karna padega. polylines/docker_extract.sh sirf streets extract karta hai |
| api/routes/v1.js search pipeline mein libpostal, placeholder, fallback queries, interpolation aur postprocessing hain | Structured address search, autocomplete aur reverse geocoding ko independently migrate karo |
| api/query/search.js Pelias queries banata hai. api/service/search.js ES hits padhta hai. api/helper/geojsonify.js Pelias Document aur center_point use karta hai | API pe GeoJSON boundary retain karo. Domain se ES fields, Pelias IDs aur point-only assumption hatao |
| Root package.json ka test script placeholder fail karta hai. Nested packages mein tests hain | Naye test suite ko separate chalao. Legacy behaviour ke contract tests pehle capture karo |

## Operating model

Basemap background dikhata hai. Importer apna catalog banata hai. Search API wahi data GeoJSON mein deti hai. Dataset ko public OSM par upload karne ya har map SDK ke liye dobara import karne ki zaroorat nahi hai.

```mermaid
flowchart TD
  A["Custom schema + mapping"] --> C["Validate feature"]
  B["OSM nodes and ways"] --> C
  C --> D["Encode searchable fields"]
  D --> E[("SQLite or PostgreSQL")]
  Q["Query + source + bbox"] --> F["Select and rank"]
  E --> F
  F --> G["GeoJSON API"]
  G --> L["Leaflet"]
  G --> M["MapLibre client"]
  T["Optional XYZ tiles"] --> L
```

### SOLID boundaries

| Principle | Concrete choice |
| --- | --- |
| Single responsibility | readers decodes formats. catalog validates and ranks. storage handles persistence. server handles HTTP |
| Open/closed | New readers emit records with id, name, geometry and props. Register one in src/engine.js without rewriting ingestion |
| Liskov substitution | All readers obey the same coordinate and identity contract. Encoders must produce comparable unit vectors within one version. Switching models requires reindexing |
| Interface segregation | Ingest uses transaction(callback). Search uses candidates(source, box) on SQLite or rank(plan) on PostgreSQL. Neither needs the other's methods |
| Dependency inversion | cli.js wires readers, SQLite and MiniLM. catalog.js depends on their small behavioural contracts. It imports no vendor SDK |

## Rollout plan and remaining production checks

1. Capture existing /v1/search, /v1/autocomplete and /v1/reverse outputs on representative addresses. Keep v1 live. Run v2 on a separate port. Validate the first real schema, source rights, coordinates and searchable fields with the data owner.
2. Start with one district. Store canonical features in PostgreSQL with unique (dataset, external_id), geometry SRID 4326, properties JSONB, version and content hash. Use a staging table per import, reconcile deletes only for explicitly complete snapshots, then promote atomically. For large OSM datasets, use osm2pgsql flex or libosmium to resolve relations and geometry outside the API.
3. Use PostGIS spatial indexes, PostgreSQL full text plus pg_trgm for lexical candidates, and pgvector for embeddings. The PostgreSQL adapter ranks in SQL. It counts every eligible match, so it may scan many vectors. Benchmark approximate top-k retrieval before changing the total count contract. Batch changed records, track model version and reindex to a new column or table before switching reads.
4. For a query like “2 km ke andar open pharmacy”, require actual user coordinates. Apply dataset permissions, ST_DWithin on indexed geography in metres, and validated opening hours with local timezone before ranking. Missing hours mean unknown. Search text and vectors within eligible records, combine ranks via reciprocal rank fusion and protect exact name matches. Measure filtered recall against exact search. A similarity score cannot prove availability or distance.
5. Benchmark English, Hinglish and Tamil separately on human-labelled queries. Compare keyword, alias-assisted hybrid and a multilingual encoder such as multilingual-e5-small with query and passage prefixes. Measure Recall@5, MRR, no-result rate, incorrect locations, p95 latency and import throughput. Include near duplicates, transliteration, stale data and hard geographic negatives.
6. Serve GeoJSON for small result sets and vector tiles for dense layers. Self-host background tiles if required. Add authentication, dataset-level access checks, request limits and observability before external deployment. Shadow queries first, then switch only the successful use cases behind a feature flag. Roll back by routing them back to v1.

## Boundaries and evidence

- SQLite scans eligible rows, computes cosine in JavaScript and sorts matches in memory. This is a single-user local demonstration. No production throughput or India-wide import claim.
- Model runs in ONNX Runtime Web using local WASM. Assets come from a pinned third-party npm distribution of sentence-transformers/all-MiniLM-L6-v2. Review model provenance before production. No paid API key is required. Infrastructure still costs money.
- In the six-place fixture, raw MiniLM “dawai ki dukaan” incorrectly matched a cafe. The hybrid dictionary corrects that example. It does not establish general Hinglish quality. “somewhere to plug in my vehicle” missed the EV charger at the demo threshold.
- Tests cover synthetic binary inputs. No original Justdial schema, customer data, full regional snapshot or live tile service was used. The Leaflet and MapLibre views were exercised in headless Chromium.

## References

[Protobuf encoding](https://protobuf.dev/programming-guides/encoding/) · [OSM PBF](https://wiki.openstreetmap.org/wiki/PBF_Format) · [Leaflet GeoJSON](https://leafletjs.com/examples/geojson/) · [MapLibre GeoJSON](https://maplibre.org/maplibre-gl-js/docs/examples/add-a-geojson-line/) · [MiniLM](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) · [Multilingual E5](https://huggingface.co/intfloat/multilingual-e5-small) · [PostGIS](https://postgis.net/docs/ST_DWithin.html) · [pgvector](https://github.com/pgvector/pgvector) · [Tile policy](https://operations.osmfoundation.org/policies/tiles/)
