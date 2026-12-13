# Run and verify Open Place

Use these commands from v2 with Node 24. The default desktop demo uses SQLite and MiniLM. The Compose configuration wires the same API to PostgreSQL. Use a trusted network. All imported properties and sources are visible through search. Add access control and request limits before exposing this service to other users.

## Local Compose deployment

Docker Compose and a host Node.js installation are needed for this walkthrough. The setup script creates two random passwords in a new .env file and refuses to overwrite existing credentials. Retain them with your database. The PostgreSQL image runs the role initialization script only on an empty volume.

```sh
node scripts/configure.js
docker compose config --quiet
docker compose up --build -d
docker compose ps -a
```

After the API reports healthy, import sample data into the shared database and verify it from the host.

```sh
docker compose exec -T api node src/cli.js import proto demo examples/places.pb examples/places.json
npm run smoke
docker compose down
```

The database is internal. The one-shot migration uses the database owner, enables extensions and grants table access to the runtime role. The API binds to host loopback on port 3100. The named database volume remains after shutdown. Mount a trusted directory read-only for your own input files. For example, with the stack running, use the following command.

```sh
docker compose run --rm --no-deps -v "$PWD/examples:/imports:ro" api node src/cli.js import osm-large district /imports/small.osm.pbf
```

The manifest was checked against the Compose specification. The container build and startup require verification on a Docker host. Back up real databases before migrations. Roll back the application by routing existing clients to v1. Preserve v2 data until reconciliation is complete.

## Checks and monitoring

| Check | Meaning |
| --- | --- |
| GET /healthz | API process responds |
| GET /readyz | Model has loaded and the database table can be queried. Failure returns 503 |
| GET /metrics | Prometheus histogram open_place_request_duration_seconds with route templates and status codes |
| npm run check | Type-check the TypeScript source |
| npm test | Node test suite with local SQLite, PGlite, PostGIS, vector, trigram and a pg TCP connection |
| npm run smoke | Check a running service seeded under the demo source. Override BASE_URL if needed |
| npm run benchmark | In-memory SQLite benchmark with six synthetic places and four queries repeated ten times per mode |

To enable the two optional test cases, install pyosmium and prepare the E5 files described in [the setup guide](README.md).

```sh
TEST_OSMIUM=1 E5_DIR="$PWD/models/e5" npm test
E5_DIR="$PWD/models/e5" npm run benchmark
```

The benchmark excludes model startup, network and rendering. It reports import duration, p50/p95 and the fraction of queries with the expected top result. It uses paraphrases to stress retrieval, not a representative mix of production queries. In the E5 sample run “quiet place to work” placed Spoke Works just above The Reading Room. Inspect real multilingual query sets before choosing thresholds. The MiniLM default benefits from a small hand-written alias table.

## Package the search client

```sh
npm pack ./sdk
```

Install the generated tarball in the consuming project. No package registry publication is needed. The SDK uses native fetch. Imports remain server-side through the CLI or src/engine.js.
