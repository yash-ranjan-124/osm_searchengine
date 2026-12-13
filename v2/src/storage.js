import { DatabaseSync } from 'node:sqlite';

function envelope({ type, coordinates }) {
  const points =
    type === 'Point'
      ? [coordinates]
      : type === 'LineString'
        ? coordinates
        : coordinates.flat(type === 'Polygon' ? 1 : 2);
  let west = 180,
    south = 90,
    east = -180,
    north = -90;
  for (const [x, y] of points) {
    west = Math.min(west, x);
    east = Math.max(east, x);
    south = Math.min(south, y);
    north = Math.max(north, y);
  }
  return [west, south, east, north];
}

export function sqlite(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS places(
      id TEXT PRIMARY KEY, source TEXT NOT NULL, feature TEXT NOT NULL, text TEXT NOT NULL,
      vector BLOB NOT NULL, version TEXT NOT NULL, west REAL, south REAL, east REAL, north REAL);
    CREATE INDEX IF NOT EXISTS places_source ON places(source);
  `);
  const upsert = db.prepare('INSERT OR REPLACE INTO places VALUES(?,?,?,?,?,?,?,?,?,?)');
  const select = db.prepare(`SELECT feature,text,vector,version FROM places
    WHERE (? IS NULL OR source=?) AND east>=? AND north>=? AND west<=? AND south<=?`);
  const remove = db.prepare('DELETE FROM places WHERE id=?');
  const unchanged = db.prepare('SELECT 1 FROM places WHERE id=? AND text=? AND version=? AND feature=?');
  function put(feature, text, vector, version) {
    upsert.run(
      feature.id,
      feature.properties.source,
      JSON.stringify(feature),
      text,
      Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength),
      version,
      ...envelope(feature.geometry),
    );
  }
  return {
    async transaction(work) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await work(
          put,
          (id) => remove.run(id),
          (id, text, v, f) => !!unchanged.get(id, text, v, JSON.stringify(f)),
        );
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    tileFeatures(box, limit) {
      return db
        .prepare(
          'SELECT feature FROM places WHERE east>=? AND north>=? AND west<=? AND south<=? ORDER BY id LIMIT ?',
        )
        .all(...box, limit)
        .map((r) => JSON.parse(r.feature));
    },
    *candidates(source = null, box = [-180, -90, 180, 90]) {
      for (const row of select.iterate(source, source, ...box)) {
        yield {
          ...row,
          feature: JSON.parse(row.feature),
          vector: new Float32Array(row.vector.slice().buffer),
        };
      }
    },
    ready: () => db.prepare('SELECT id FROM places LIMIT 0').all(),
    close: () => db.close(),
  };
}
