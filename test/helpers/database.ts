import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import argon2 from 'argon2';
import { Pool } from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { databaseOptions } from '../../src/config/database.js';
import type { Invoice } from '../../src/types/billing.types.js';

loadEnvFile('.env');

export function useDatabase() {
  const schema = 'refund_test_' + randomBytes(12).toString('hex');
  const poolConfig = { ...databaseOptions(), options: `-c search_path=${schema}` };
  const pool = new Pool(poolConfig);

  beforeAll(async () => {
    await pool.query(`CREATE SCHEMA ${schema}`);
    await pool.query(await readFile('schema.sql', 'utf8'));
  });

  afterAll(async () => {
    try {
      await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await pool.end();
    }
  });

  return pool;
}

export function useBillingFixtures() {
  const pool = useDatabase();
  const password = randomUUID();
  const adminId = randomUUID();
  const memberId = randomUUID();
  const otherId = randomUUID();

  beforeAll(async () => {
    const hash = await argon2.hash(password, { type: argon2.argon2id });
    await pool.query(
      `INSERT INTO accounts (id, email, role, password_hash) VALUES
       ($1, 'admin@billing.test', 'admin', $4), ($2, 'member@billing.test', 'member', $4),
       ($3, 'other@billing.test', 'member', $4)`,
      [adminId, memberId, otherId, hash],
    );
  });

  async function invoice(
    owner: string = memberId,
    status: Invoice['status'] = 'paid',
    amountCents = 2399,
  ) {
    const id = randomUUID();
    await pool.query(
      'INSERT INTO invoices (id, member_id, amount_cents, status) VALUES ($1, $2, $3, $4)',
      [id, owner, amountCents, status],
    );
    return id;
  }

  return { pool, password, adminId, memberId, otherId, invoice };
}
