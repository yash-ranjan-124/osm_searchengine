import pg from 'pg';
import { readFile } from 'node:fs/promises';
if (!process.env.DATABASE_URL) throw Error('Set DATABASE_URL to migrate PostgreSQL');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query(await readFile(new URL('schema.sql', import.meta.url), 'utf8'));
  if (process.env.GRANT_APP_ROLE === '1')
    await client.query('GRANT SELECT, INSERT, UPDATE, DELETE ON open_places TO open_place');
  await client.query('COMMIT');
} finally {
  await client.end();
}
