import { randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import type { Pool } from 'pg';
import { pino } from 'pino';
import request from 'supertest';
import { buildApp } from '../../src/app.js';

export function createRequests(pool: Pool) {
  let output = '';
  const sink = new Writable({
    write(chunk, _, done) {
      output += chunk.toString();
      done();
    },
  });
  const secret = randomBytes(32).toString('hex');
  const log = pino(sink);
  const app = buildApp(pool, secret, log);
  const api = request(app);

  function login(email: string, password: string) {
    return api.post('/auth/login').send({ email, password });
  }

  function read(id: string, authorization: string) {
    return api.get(`/invoices/${id}`).set('Authorization', authorization);
  }

  function refund(id: string, authorization: string) {
    return api.post(`/invoices/${id}/refund`).set('Authorization', authorization);
  }

  return { api, secret, login, read, refund, logs: () => output };
}
