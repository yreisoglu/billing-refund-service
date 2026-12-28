import { EventEmitter } from 'node:events';
import { Pool } from 'pg';
import { expect, it, vi } from 'vitest';
import { inTransaction } from '../../src/transaction.js';

function transactionFixture() {
  const pool = new Pool();
  const query = vi.fn<(sql: string) => Promise<void>>().mockResolvedValue(undefined);
  const release = vi.fn();
  const client = Object.assign(new EventEmitter(), { query, release });
  const connect = vi.fn(async () => client);
  Object.assign(pool, { connect });
  return { pool, client, query, release, connect };
}

it('reports a connection failure without running the work', async () => {
  const { pool, connect } = transactionFixture();
  const cause = new Error('connection unavailable');
  connect.mockRejectedValueOnce(cause);
  const work = vi.fn();

  await expect(inTransaction(pool, work)).rejects.toMatchObject({ operation: 'connect', cause });
  expect(work).not.toHaveBeenCalled();
});

it('reports a failed commit, attempts rollback and releases the client', async () => {
  const { pool, client, query, release } = transactionFixture();
  const cause = new Error('commit failed');
  query.mockResolvedValueOnce(undefined).mockRejectedValueOnce(cause);

  await expect(inTransaction(pool, async () => 'receipt')).rejects.toMatchObject({
    operation: 'commit',
    cause,
  });
  expect(query.mock.calls).toEqual([['BEGIN'], ['COMMIT'], ['ROLLBACK']]);
  expect(release).toHaveBeenCalledExactlyOnceWith(false);
  expect(client.listenerCount('error')).toBe(0);
});

it('handles a connection error during work and never reuses the broken client', async () => {
  const { pool, client, release } = transactionFixture();
  const failure = new Error('connection lost');

  const transaction = inTransaction(pool, async () => {
    client.emit('error', failure);
    throw failure;
  });

  await expect(transaction).rejects.toBe(failure);
  expect(release).toHaveBeenCalledExactlyOnceWith(true);
  expect(client.listenerCount('error')).toBe(0);
});

it('discards the connection and preserves both errors if rollback fails', async () => {
  const { pool, query, release } = transactionFixture();
  const workError = new Error('write failed');
  const rollbackError = new Error('rollback failed');
  query.mockResolvedValueOnce(undefined).mockRejectedValueOnce(rollbackError);

  const transaction = inTransaction(pool, async () => {
    throw workError;
  });
  await expect(transaction).rejects.toMatchObject({
    operation: 'rollback',
    cause: { errors: [workError, rollbackError] },
  });
  expect(query.mock.calls).toEqual([['BEGIN'], ['ROLLBACK']]);
  expect(release).toHaveBeenCalledExactlyOnceWith(true);
});
