import type { Pool, PoolClient } from 'pg';
import { DatabaseError, failedAt } from './errors/databaseError.js';

export async function inTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect().catch(failedAt('connect'));
  let discard = false;

  function onConnectionError() {
    discard = true;
  }

  // The pool only listens for connection errors while the client is idle.
  client.on('error', onConnectionError);
  try {
    await client.query('BEGIN').catch(failedAt('begin'));
    const result = await work(client);
    await client.query('COMMIT').catch(failedAt('commit'));
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      discard = true;
      const cause = new AggregateError([error, rollbackError]);
      const originalOperation = error instanceof DatabaseError ? error.operation : undefined;
      throw new DatabaseError('rollback', cause, originalOperation);
    }
    throw error;
  } finally {
    client.off('error', onConnectionError);
    client.release(discard);
  }
}
