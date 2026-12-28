import { once } from 'node:events';
import { createServer } from 'node:http';
import { Pool } from 'pg';
import { pino } from 'pino';
import { buildApp } from './app.js';
import { checkDatabase, databaseOptions } from './config/database.js';
import { serverEnv } from './config/env.js';
import { reportFailure } from './errors/reportFailure.js';
import { shutdown } from './shutdown.js';

async function start() {
  const env = serverEnv.parse(process.env);
  const poolConfig = databaseOptions(env);
  const pool = new Pool(poolConfig);
  const log = pino();
  const app = buildApp(pool, env.JWT_SECRET, log);
  const server = createServer(app);
  pool.on('error', () => log.error('Lost idle database connection'));
  try {
    await checkDatabase(pool);
    server.listen(env.PORT, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    await pool.end();
    throw error;
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => shutdown(server, pool, log));
  }
}

start().catch((error) => reportFailure(error, 'HTTP server startup'));
