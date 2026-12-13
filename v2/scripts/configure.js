import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
const password = () => randomBytes(24).toString('hex');
await writeFile('.env', 'POSTGRES_PASSWORD=' + password() + '\nAPP_PASSWORD=' + password() + '\n', {
  flag: 'wx',
  mode: 0o600,
});
