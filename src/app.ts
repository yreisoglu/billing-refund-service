import express from 'express';
import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { requireAuth } from './middleware/requireAuth.js';
import { AccountRepository } from './repositories/account.repository.js';
import { InvoiceRepository } from './repositories/invoice.repository.js';
import { authRouter } from './routes/auth.routes.js';
import { invoiceRouter } from './routes/invoice.routes.js';
import { AuthService } from './services/auth.service.js';
import { BillingService } from './services/billing.service.js';

export function buildApp(pool: Pool, secret: string, log: Logger) {
  const app = express();
  app.disable('x-powered-by');
  app.enable('case sensitive routing');

  const accountRepository = new AccountRepository(pool);
  const invoiceRepository = new InvoiceRepository(pool);

  const authService = new AuthService(accountRepository, secret);
  const billingService = new BillingService(invoiceRepository);

  const authMiddleware = requireAuth(authService);
  const handleError = errorHandler(log);

  const authRoutes = authRouter(authService);
  const invoiceRoutes = invoiceRouter(billingService, authMiddleware);

  app.use('/auth', authRoutes, handleError);
  app.use('/invoices', invoiceRoutes, handleError);
  app.use(notFound, handleError);
  return app;
}
