import type { Pool, PoolConfig } from 'pg';
import { failedAt } from '../errors/databaseError.js';
import { databaseEnv, type DatabaseEnv } from './env.js';

const CONNECTION_TIMEOUT_MS = 3000;
const STATEMENT_TIMEOUT_MS = 5000;

export function databaseOptions(env: DatabaseEnv = databaseEnv.parse(process.env)): PoolConfig {
  return {
    host: env.PGHOST,
    port: env.PGPORT,
    user: env.PGUSER,
    password: env.PGPASSWORD,
    database: env.PGDATABASE,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    statement_timeout: STATEMENT_TIMEOUT_MS,
  };
}

export async function checkDatabase(pool: Pool) {
  await pool.query('SELECT 1').catch(failedAt('connect'));
  await pool
    .query(
      `SELECT id, email, password_hash, role FROM accounts LIMIT 0;
       SELECT id, member_id, amount_cents, status FROM invoices LIMIT 0;
       SELECT id, invoice_id, created_by, amount_cents, created_at FROM refunds LIMIT 0`,
    )
    .catch(failedAt('check_schema'));
}
