import { z } from 'zod';

export const createInvoiceBody = z.strictObject({
  member_email: z.email().max(254).toLowerCase(),
  amount_cents: z.int32().positive(),
});
export type CreateInvoice = z.infer<typeof createInvoiceBody>;

export const invoicePath = z.object({ id: z.uuid() });
export const emptyBody = z.strictObject({}).optional();
