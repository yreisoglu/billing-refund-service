import { expect, it } from 'vitest';
import { InvoiceRepository } from '../../src/repositories/invoice.repository.js';
import { useBillingFixtures } from '../helpers/database.js';

const { pool, invoice, adminId } = useBillingFixtures();

it('holds the invoice row lock until the transaction commits', async () => {
  const id = await invoice();
  const repository = new InvoiceRepository(pool);
  const other = await pool.connect();
  const lock = 'SELECT id FROM invoices WHERE id = $1 FOR UPDATE NOWAIT';

  try {
    await repository.transaction(async (tx) => {
      await tx.lockInvoice(id);
      await expect(other.query(lock, [id])).rejects.toMatchObject({ code: '55P03' });
    });
    expect((await other.query(lock, [id])).rows).toEqual([{ id }]);
  } finally {
    other.release();
  }
});

it('rejects a second receipt for the same invoice at the database level', async () => {
  const id = await invoice();
  const insert = `INSERT INTO refunds (invoice_id, created_by, amount_cents)
                  SELECT id, $2, amount_cents FROM invoices WHERE id = $1`;
  await pool.query(insert, [id, adminId]);
  await expect(pool.query(insert, [id, adminId])).rejects.toMatchObject({ code: '23505' });
});
