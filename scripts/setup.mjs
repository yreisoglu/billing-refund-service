import { randomBytes } from 'node:crypto';
import { statSync, writeFileSync } from 'node:fs';

const secret = () => randomBytes(32).toString('hex');
const settings = [
  'PGHOST=127.0.0.1',
  'PGPORT=55491',
  'PGDATABASE=billing',
  'PGUSER=billing',
  `PGPASSWORD=${secret()}`,
  `JWT_SECRET=${secret()}`,
  'PORT=3000',
  `ADMIN_PASSWORD=${secret()}`,
  `MEMBER_PASSWORD=${secret()}`,
];

try {
  writeFileSync('.env', settings.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  console.log('Created a private .env for local use.');
} catch (error) {
  if (error.code !== 'EEXIST' || !statSync('.env').isFile()) throw error;
  console.log('Using existing .env. No changes made.');
}
