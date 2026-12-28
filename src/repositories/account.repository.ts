import type { Pool } from 'pg';
import { failedAt } from '../errors/databaseError.js';
import type { Actor } from '../types/billing.types.js';

type Credentials = { id: string; password_hash: string };

export class AccountRepository {
  constructor(private readonly pool: Pool) {}

  async findCredentialsByEmail(email: string) {
    const result = await this.pool
      .query<Credentials>('SELECT id, password_hash FROM accounts WHERE email = $1', [email])
      .catch(failedAt('read_credentials'));
    return result.rows[0];
  }

  async findAccountById(id: string) {
    const result = await this.pool
      .query<Actor>('SELECT id, role FROM accounts WHERE id = $1', [id])
      .catch(failedAt('read_role'));
    return result.rows[0];
  }
}
