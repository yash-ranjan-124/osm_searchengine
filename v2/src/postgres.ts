import pg from 'pg';
import type { Feature, RequestPlan, Collection, Work } from './contracts.ts';

type Run = (sql: string, values: unknown[]) => Promise<{ rows: Record<string, any>[] }>;
type Transaction = <T>(work: (run: Run) => Promise<T>) => Promise<T>;
const upsert = `INSERT INTO open_places(id,source,feature,geom,body,embedding,model)
 VALUES ($1,$2,$3,ST_SetSRID(ST_GeomFromGeoJSON($4::text),4326),$5,$6::vector,$7)
 ON CONFLICT(id) DO UPDATE SET feature=excluded.feature,geom=excluded.geom,
 body=excluded.body,embedding=excluded.embedding,model=excluded.model`;

export function repository(run: Run, transaction: Transaction) {
  return {
    transaction<T>(work: Work<T>) {
      return transaction((exec) =>
        work(
          async (f, text, v, version) => {
            await exec(upsert, [
              f.id,
              f.properties.source,
              JSON.stringify(f),
              JSON.stringify(f.geometry),
              text,
              JSON.stringify([...v]),
              version,
            ]);
          },
          async (id) => {
            await exec('DELETE FROM open_places WHERE id=$1', [id]);
          },
          async (id, text, v, f) =>
            (
              await exec(
                'SELECT 1 FROM open_places WHERE id=$1 AND body=$2 AND model=$3 AND feature=$4::jsonb',
                [id, text, v, JSON.stringify(f)],
              )
            ).rows.length > 0,
        ),
      );
    },
    async tileFeatures(box: number[], limit: number) {
      const result = await run(
        'SELECT feature FROM open_places WHERE geom && ST_MakeEnvelope($1,$2,$3,$4,4326) ORDER BY id LIMIT $5',
        [...box, limit],
      );
      return result.rows.map((r) => r.feature as Feature);
    },
    async rank(p: RequestPlan): Promise<Collection> {
      const args: unknown[] = [];
      const bind = (value: unknown) => '$' + args.push(value);
      const filters: string[] = [];
      if (p.source !== null) filters.push('source=' + bind(p.source));
      if (p.box) filters.push('geom && ST_MakeEnvelope(' + p.box.map(bind).join(',') + ',4326)');
      const f = p.filters;
      if (f.near) {
        const [x, y, r] = f.near.map(bind);
        filters.push(
          `ST_DWithin(geom::geography,ST_SetSRID(ST_MakePoint(${x},${y}),4326)::geography,${r})`,
        );
      }
      if (f.category) filters.push("lower(feature #>> '{properties,category}')=" + bind(f.category));
      if (f.area) filters.push("lower(feature #>> '{properties,area}')=" + bind(f.area));
      if (f.always)
        filters.push(
          "lower(coalesce(feature #>> '{properties,opening_hours}',feature #>> '{properties,hours}')) IN ('24/7','24 hours')",
        );
      if (f.wifi)
        filters.push(
          "lower(coalesce(feature #>> '{properties,wifi}',CASE WHEN feature #>> '{properties,internet_access}'='wlan' THEN 'wlan' END)) IN ('wlan','yes','true')",
        );
      const where = filters.length ? filters.join(' AND ') : 'TRUE';
      let sql: string;
      if (!p.q) {
        sql = `SELECT feature,count(*) over() AS matched FROM open_places WHERE ${where} ORDER BY id LIMIT ${bind(p.limit)}`;
      } else {
        const parts: string[] = [];
        if (p.mode !== 'semantic') {
          const text = bind(p.effective),
            name = "(feature #>> '{properties,name}')";
          const ts = "plainto_tsquery('simple'," + text + ')';
          parts.push(`SELECT id, ts_rank(terms,${ts})+similarity(${name},${text})+
         CASE WHEN lower(${name})=lower(${text}) THEN 2 ELSE 0 END AS score
         FROM open_places WHERE ${where} AND (terms @@ ${ts} OR ${name} % ${text})`);
        }
        if (p.query) {
          const distance = '(embedding <=> ' + bind(JSON.stringify([...p.query])) + '::vector)';
          parts.push(`SELECT id,1-${distance} AS score FROM open_places
         WHERE ${where} AND model=${bind(p.version)} AND ${distance}<=${bind(1 - p.threshold)}`);
        }
        sql = `WITH hits AS (${parts.join(' UNION ALL ')}),
       ranked AS (SELECT id,sum(score) AS score FROM hits GROUP BY id)
       SELECT feature, score, count(*) over() AS matched FROM ranked JOIN open_places USING(id)
       ORDER BY score DESC,id LIMIT ${bind(p.limit)}`;
      }
      const { rows } = await run(sql, args);
      return {
        type: 'FeatureCollection',
        matched: Number(rows[0]?.matched ?? 0),
        query: p.effective,
        features: rows.map((r) =>
          r.score == null ? (r.feature as Feature) : { ...r.feature, score: Number(r.score) },
        ),
      };
    },
  };
}

export function postgres(connectionString: string) {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
  const repo = repository(
    (sql, args) => pool.query(sql, args),
    async (work) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work((sql, args) => client.query(sql, args));
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
  );
  return {
    ...repo,
    ready: () => pool.query('SELECT id FROM open_places LIMIT 0'),
    close: () => pool.end(),
  };
}
