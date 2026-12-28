import { once } from 'node:events';
import { createServer } from 'node:http';
import { loadEnvFile } from 'node:process';
import { Pool } from 'pg';
import { pino } from 'pino';
import request from 'supertest';
import { expect, it } from 'vitest';
import { databaseOptions } from '../../src/config/database.js';
import { shutdown } from '../../src/shutdown.js';

it('lets an active HTTP request finish its database work before pool shutdown', async () => {
  loadEnvFile('.env');
  const config = databaseOptions();
  const pool = new Pool(config);
  const log = pino({ level: 'silent' });
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');

  server.once('request', (_request, response) => {
    shutdown(server, pool, log);
    pool
      .query('SELECT 1 AS value')
      .then(({ rows }) => response.end(String(rows[0].value)))
      .catch(() => response.writeHead(500).end());
  });

  try {
    await request(server).get('/').expect(200, '1');
    expect(server.listening).toBe(false);
    await expect.poll(() => pool.ended).toBe(true);
  } finally {
    server.close();
    if (!pool.ending) await pool.end();
  }
});
