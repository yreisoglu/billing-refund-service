import { ApplicationError } from '../errors/applicationError.js';
import type { InvoiceRepository } from '../repositories/invoice.repository.js';
import type { CreateInvoice } from '../schemas/invoice.schema.js';
import type { Actor, Invoice, RefundEntry } from '../types/billing.types.js';

export function fullRefund(invoice: Invoice, adminId: string): RefundEntry {
  if (invoice.status === 'pending') throw new ApplicationError('invoice_unpaid');
  if (invoice.status === 'refunded') throw new ApplicationError('already_refunded');
  return { invoice_id: invoice.id, amount_cents: invoice.amount_cents, created_by: adminId };
}

export class BillingService {
  constructor(private readonly invoices: InvoiceRepository) {}

  async createInvoice(input: CreateInvoice, actor: Actor) {
    if (actor.role !== 'admin') throw new ApplicationError('admin_required');
    const invoice = await this.invoices.insertPaidInvoice(input.member_email, input.amount_cents);
    if (!invoice) throw new ApplicationError('member_not_found');
    return invoice;
  }

  async getInvoice(id: string, actor: Actor) {
    const invoice = await this.invoices.findInvoiceById(id);
    if (!invoice) throw new ApplicationError('invoice_not_found');

    const isAdmin = actor.role === 'admin';
    const isOwner = invoice.member_id === actor.id;
    // A member must not learn whether another member's invoice exists.
    if (!isAdmin && !isOwner) throw new ApplicationError('invoice_not_found');

    return invoice;
  }

  async refund(id: string, actor: Actor) {
    if (actor.role !== 'admin') throw new ApplicationError('admin_required');

    return this.invoices.transaction(async (tx) => {
      // A competing refund may commit while we wait, so check status only after locking.
      const invoice = await tx.lockInvoice(id);
      if (!invoice) throw new ApplicationError('invoice_not_found');

      const refundEntry = fullRefund(invoice, actor.id);
      return tx.recordRefund(refundEntry);
    });
  }
}
