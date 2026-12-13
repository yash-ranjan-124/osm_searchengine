CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE IF NOT EXISTS open_places (
 id text PRIMARY KEY,
 source text NOT NULL,
 feature jsonb NOT NULL,
 geom geometry(Geometry,4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
 body text NOT NULL,
 terms tsvector GENERATED ALWAYS AS (to_tsvector('simple',body)) STORED,
 embedding vector(384) NOT NULL,
 model text NOT NULL
);
CREATE INDEX IF NOT EXISTS places_dataset ON open_places(source);
CREATE INDEX IF NOT EXISTS places_geom ON open_places USING gist(geom);
CREATE INDEX IF NOT EXISTS places_geo ON open_places USING gist((geom::geography));
CREATE INDEX IF NOT EXISTS places_text ON open_places USING gin(terms);
CREATE INDEX IF NOT EXISTS places_name ON open_places USING gin((feature #>> '{properties,name}') gin_trgm_ops);
CREATE INDEX IF NOT EXISTS places_embedding ON open_places USING hnsw(embedding vector_cosine_ops);
