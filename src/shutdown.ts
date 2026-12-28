import type { Server } from 'node:http';
import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { reportFailure } from './errors/reportFailure.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

export function shutdown(server: Server, pool: Pool, log: Logger) {
  if (!server.listening) return;
  const timer = setTimeout(() => {
    log.error({ timeoutMs: SHUTDOWN_TIMEOUT_MS }, 'Shutdown timed out');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  // Active requests may still need the pool to commit or roll back.
  server.close(() => {
    pool
      .end()
      .then(() => clearTimeout(timer))
      .catch((error) => reportFailure(error, 'Database pool shutdown'));
  });
}
