import { expect, it } from 'vitest';
import { checkDatabase } from '../../src/config/database.js';
import { useDatabase } from '../helpers/database.js';

const pool = useDatabase();

it('accepts the installed schema and rejects a missing refund column at startup', async () => {
  await checkDatabase(pool);
  await pool.query('ALTER TABLE refunds RENAME COLUMN created_by TO legacy_author');
  try {
    await expect(checkDatabase(pool)).rejects.toMatchObject({
      operation: 'check_schema',
      cause: { code: '42703' },
    });
  } finally {
    await pool.query('ALTER TABLE refunds RENAME COLUMN legacy_author TO created_by');
  }
});
