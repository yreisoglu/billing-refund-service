import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { beforeEach, expect, it } from 'vitest';
import { seedDemoAccounts } from '../../scripts/seedAccounts.js';
import { DatabaseError } from '../../src/errors/databaseError.js';
import { useDatabase } from '../helpers/database.js';

const pool = useDatabase();
const passwords = { admin: randomUUID(), member: randomUUID() };

beforeEach(async () => {
  await pool.query('DELETE FROM accounts');
});

it('reseeds the same two accounts and restores their roles and passwords', async () => {
  await seedDemoAccounts(pool, { admin: randomUUID(), member: randomUUID() });
  const original = await pool.query('SELECT id, email FROM accounts ORDER BY email');
  expect(original.rows).toEqual([
    { id: expect.any(String), email: 'admin@billing.test' },
    { id: expect.any(String), email: 'member@billing.test' },
  ]);
  await pool.query(
    "UPDATE accounts SET role = CASE role WHEN 'admin' THEN 'member' ELSE 'admin' END",
  );

  await seedDemoAccounts(pool, passwords);
  const restored = await pool.query('SELECT * FROM accounts ORDER BY email');
  expect(restored.rows).toMatchObject([
    { ...original.rows[0], role: 'admin' },
    { ...original.rows[1], role: 'member' },
  ]);
  for (const account of restored.rows) {
    const password = account.role === 'admin' ? passwords.admin : passwords.member;
    expect(await argon2.verify(account.password_hash, password)).toBe(true);
  }
});

it('rolls back the admin write if the member write fails', async () => {
  await pool.query(
    "ALTER TABLE accounts ADD CONSTRAINT reject_member CHECK (email <> 'member@billing.test')",
  );
  try {
    await expect(seedDemoAccounts(pool, passwords)).rejects.toThrow(DatabaseError);
    expect((await pool.query('SELECT email FROM accounts')).rows).toEqual([]);
  } finally {
    await pool.query('ALTER TABLE accounts DROP CONSTRAINT reject_member');
  }
});
