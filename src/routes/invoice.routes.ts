import { constants } from 'node:http2';
import { Router } from 'express';
import { jsonBody } from '../middleware/jsonBody.js';
import type { AuthenticatedHandler } from '../middleware/requireAuth.js';
import { createInvoiceBody, emptyBody, invoicePath } from '../schemas/invoice.schema.js';
import type { BillingService } from '../services/billing.service.js';

export function invoiceRouter(billing: BillingService, requireAuth: AuthenticatedHandler) {
  const router = Router({ caseSensitive: true, strict: true });

  router.post('/', jsonBody, requireAuth, async function handleCreateInvoice(request, response) {
    const input = createInvoiceBody.parse(request.body);
    const invoice = await billing.createInvoice(input, response.locals.actor);
    response.status(constants.HTTP_STATUS_CREATED).json(invoice);
  });

  router.get('/:id', requireAuth, async function handleGetInvoice(request, response) {
    const { id } = invoicePath.parse(request.params);
    const invoice = await billing.getInvoice(id, response.locals.actor);
    response.json(invoice);
  });

  router.post(
    '/:id/refund',
    jsonBody,
    requireAuth,
    async function handleRefundInvoice(request, response) {
      const { id } = invoicePath.parse(request.params);
      emptyBody.parse(request.body);
      const receipt = await billing.refund(id, response.locals.actor);
      response.status(constants.HTTP_STATUS_CREATED).json(receipt);
    },
  );

  return router;
}
