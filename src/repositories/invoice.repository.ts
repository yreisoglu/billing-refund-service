import type { Pool, PoolClient } from 'pg';
import { DatabaseError, failedAt } from '../errors/databaseError.js';
import { inTransaction } from '../transaction.js';
import type { Invoice, RefundEntry, RefundReceipt } from '../types/billing.types.js';

export class InvoiceRepository {
  constructor(private readonly pool: Pool) {}

  async insertPaidInvoice(email: string, amountCents: number) {
    const result = await this.pool
      .query<Invoice>(
        `INSERT INTO invoices (member_id, amount_cents, status)
         SELECT id, $2, 'paid' FROM accounts WHERE email = $1 AND role = 'member'
         RETURNING id, member_id, amount_cents, status`,
        [email, amountCents],
      )
      .catch(failedAt('insert_invoice'));
    return result.rows[0];
  }

  async findInvoiceById(id: string) {
    const result = await this.pool
      .query<Invoice>(
        `SELECT id, member_id, amount_cents, status
         FROM invoices
         WHERE id = $1`,
        [id],
      )
      .catch(failedAt('read_invoice'));
    return result.rows[0];
  }

  transaction<T>(work: (tx: RefundTransaction) => Promise<T>) {
    return inTransaction(this.pool, (client) => {
      const transaction = new RefundTransaction(client);
      return work(transaction);
    });
  }
}

class RefundTransaction {
  constructor(private readonly client: PoolClient) {}

  async lockInvoice(id: string) {
    const result = await this.client
      .query<Invoice>(
        `SELECT id, member_id, amount_cents, status
         FROM invoices
         WHERE id = $1
         FOR UPDATE`,
        [id],
      )
      .catch(failedAt('lock_invoice'));
    return result.rows[0];
  }

  async recordRefund(entry: RefundEntry) {
    const result = await this.client
      .query<RefundReceipt>(
        `INSERT INTO refunds (invoice_id, created_by, amount_cents)
         VALUES ($1, $2, $3)
         RETURNING id, invoice_id, amount_cents, created_at`,
        [entry.invoice_id, entry.created_by, entry.amount_cents],
      )
      .catch(failedAt('insert_refund'));
    const receipt = result.rows[0];
    if (!receipt) throw new DatabaseError('insert_refund');

    const update = await this.client
      .query(
        `UPDATE invoices
         SET status = 'refunded'
         WHERE id = $1 AND status = 'paid'`,
        [entry.invoice_id],
      )
      .catch(failedAt('update_invoice'));
    if (update.rowCount !== 1) throw new DatabaseError('update_invoice');
    return receipt;
  }
}
