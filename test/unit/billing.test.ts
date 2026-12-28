import { expect, it } from 'vitest';
import { ApplicationError } from '../../src/errors/applicationError.js';
import { fullRefund } from '../../src/services/billing.service.js';
import type { Invoice } from '../../src/types/billing.types.js';

const paid: Invoice = { id: 'invoice', member_id: 'member', amount_cents: 2399, status: 'paid' };

it.each([1, 99, 2399, 4900, 2_147_483_647])(
  'credits exactly %i cents and records the admin',
  (amount) => {
    const invoice = { ...paid, amount_cents: amount };
    expect(fullRefund(invoice, 'admin')).toEqual({
      invoice_id: 'invoice',
      created_by: 'admin',
      amount_cents: amount,
    });
  },
);

it.each([
  ['pending', 'invoice_unpaid'],
  ['refunded', 'already_refunded'],
] as const)('rejects a %s invoice', (status, reason) => {
  const refund = () => fullRefund({ ...paid, status }, 'admin');
  expect(refund).toThrow(ApplicationError);
  expect(refund).toThrow(reason);
});
