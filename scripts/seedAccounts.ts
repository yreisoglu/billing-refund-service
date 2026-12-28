import argon2 from 'argon2';
import type { Pool } from 'pg';
import { failedAt } from '../src/errors/databaseError.js';
import { inTransaction } from '../src/transaction.js';

export async function seedDemoAccounts(pool: Pool, passwords: { admin: string; member: string }) {
  const roles = ['admin', 'member'] as const;
  const accounts = await Promise.all(
    roles.map(async (role) => ({
      role,
      passwordHash: await argon2.hash(passwords[role], { type: argon2.argon2id }),
    })),
  );

  await inTransaction(pool, async (client) => {
    for (const { role, passwordHash } of accounts) {
      await client
        .query(
          `INSERT INTO accounts (email, role, password_hash)
           VALUES ($1, $2, $3)
           ON CONFLICT (email) DO UPDATE
           SET role = EXCLUDED.role, password_hash = EXCLUDED.password_hash`,
          [`${role}@billing.test`, role, passwordHash],
        )
        .catch(failedAt('seed_accounts'));
    }
  });
}
