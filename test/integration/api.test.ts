import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { assert, beforeAll, describe, expect, it } from 'vitest';
import { useBillingFixtures } from '../helpers/database.js';
import { createRequests } from '../helpers/requests.js';

const { pool, password, adminId, memberId, otherId, invoice } = useBillingFixtures();
const { api, secret, login, read, refund, logs } = createRequests(pool);
let admin: string;
let member: string;

function logEvent(requestId: string) {
  return logs()
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .find((row) => row.reqId === requestId);
}

async function loginAs(email: string) {
  const response = await login(email, password).expect(200);
  return `Bearer ${response.body.token}`;
}

async function createAdmin() {
  const id = randomUUID();
  const email = `${id}@billing.test`;
  await pool.query(
    `INSERT INTO accounts (id, email, role, password_hash)
    SELECT $1, $2, 'admin', password_hash FROM accounts WHERE id = $3`,
    [id, email, adminId],
  );
  return { id, token: await loginAs(email) };
}

beforeAll(async () => {
  admin = await loginAs('admin@billing.test');
  member = await loginAs('member@billing.test');
});

describe('Error logging', () => {
  it('logs an unknown route by request ID without the raw path or query', async () => {
    const path = randomUUID();
    const query = randomUUID();
    const response = await api.get(`/unknown/${path}?key=${query}`).expect(404);
    expect(response.body).toEqual({ error: 'route_not_found', requestId: expect.any(String) });
    expect(logEvent(response.body.requestId)).toMatchObject({
      level: 40,
      status: 404,
      code: 'route_not_found',
    });
    expect(logs()).not.toContain(path);
    expect(logs()).not.toContain(query);
  });

  it('assigns a distinct request ID to each failure on the same route', async () => {
    const first = await api.get('/unknown').expect(404);
    const second = await api.get('/unknown').expect(404);
    expect(first.body.requestId).not.toBe(second.body.requestId);
    for (const response of [first, second]) {
      expect(logEvent(response.body.requestId)).toMatchObject({ code: 'route_not_found' });
    }
  });
});

describe('POST /auth/login', () => {
  it.each([
    ['an invalid email', { email: 'invalid', password }],
    ['an empty password', { email: 'member@billing.test', password: '' }],
    [
      'a password longer than 256 characters',
      { email: 'member@billing.test', password: 'x'.repeat(257) },
    ],
    ['an extra field', { email: 'member@billing.test', password, role: 'admin' }],
  ] as const)('rejects %s at login', async (_, body) => {
    const response = await api.post('/auth/login').send(body).expect(400);
    expect(response.body).toEqual({ error: 'invalid_input', requestId: expect.any(String) });
  });

  it('accepts a 256-character password for validation', async () => {
    const denied = await login('member@billing.test', 'x'.repeat(256)).expect(401);
    expect(denied.body.error).toBe('invalid_credentials');
  });

  it('normalizes uppercase email addresses before login', async () => {
    const authorization = await loginAs('MEMBER@BILLING.TEST');
    const id = await invoice();
    await read(id, authorization).expect(200);
  });

  it('rejects an unknown account like an incorrect password', async () => {
    const denied = await login('missing@billing.test', password).expect(401);
    expect(denied.body).toEqual({ error: 'invalid_credentials', requestId: expect.any(String) });
  });

  it('signs a token for the member with a lifetime of exactly 900 seconds', () => {
    const claims = jwt.verify(member.slice('Bearer '.length), secret, { algorithms: ['HS256'] });
    assert(typeof claims !== 'string' && typeof claims.iat === 'number');
    expect(claims.sub).toBe(memberId);
    expect(claims.exp).toBe(claims.iat + 900);
  });

  it('returns only a token and keeps credentials out of failures and logs', async () => {
    const success = await login('member@billing.test', password);
    expect(success.body).toEqual({ token: expect.any(String) });
    expect(success.headers['cache-control']).toBe('no-store');
    const wrong = randomUUID();
    const denied = await login('member@billing.test', wrong);
    expect(denied.statusCode).toBe(401);
    expect(denied.headers['www-authenticate']).toBeUndefined();
    expect(denied.body).toEqual({ error: 'invalid_credentials', requestId: expect.any(String) });
    expect(logs()).toContain(denied.body.requestId);
    for (const hidden of [wrong, password, 'member@billing.test', success.body.token]) {
      expect(logs()).not.toContain(hidden);
    }
  });
});

describe('Bearer authentication', () => {
  it('rejects missing, malformed and expired identities', async () => {
    const id = await invoice();
    await api.get(`/invoices/${id}`).expect(401).expect('WWW-Authenticate', 'Bearer');
    await refund(id, 'Bearer invalid').expect(401).expect('WWW-Authenticate', 'Bearer');
    const expired = jwt.sign({ sub: adminId, iat: 1, exp: 2 }, secret);
    await refund(id, `Bearer ${expired}`).expect(401);
  });

  it.each([
    [
      'a different signing key',
      () => jwt.sign({ sub: adminId }, randomUUID(), { expiresIn: '15m' }),
    ],
    ['no subject', () => jwt.sign({}, secret, { expiresIn: '15m' })],
    ['no expiration', () => jwt.sign({ sub: adminId }, secret)],
    [
      'a disallowed algorithm',
      () => jwt.sign({ sub: adminId }, secret, { algorithm: 'HS384', expiresIn: '15m' }),
    ],
  ] as const)('rejects a token with %s before refunding', async (_, signToken) => {
    const id = await invoice();
    const token = signToken();
    const denied = await refund(id, `Bearer ${token}`).expect(401);
    expect(denied.body.error).toBe('invalid_token');
    expect(denied.headers['www-authenticate']).toBe('Bearer');
    const unchanged = await read(id, member).expect(200);
    expect(unchanged.body.status).toBe('paid');
  });

  it('accepts one Bearer token regardless of scheme casing and rejects extra fields', async () => {
    const id = await invoice();
    const token = member.slice('Bearer '.length);
    await read(id, `bEaReR   ${token}`).expect(200);
    await read(id, `Basic ${token}`).expect(401);
    await read(id, `Bearer ${token} extra`).expect(401);
  });
});

describe('Invoice permissions', () => {
  it('returns only the invoice fields to its owner and an admin', async () => {
    const id = await invoice(memberId, 'paid', 1350);
    for (const token of [member, admin]) {
      const response = await read(id, token).expect(200);
      expect(response.body).toEqual({
        id,
        member_id: memberId,
        amount_cents: 1350,
        status: 'paid',
      });
    }
  });

  it('forbids a member from refunding another member’s invoice', async () => {
    const id = await invoice(otherId);
    const denied = await refund(id, member).expect(403);
    expect(denied.body.error).toBe('admin_required');
    const unchanged = await read(id, admin).expect(200);
    expect(unchanged.body.status).toBe('paid');
  });

  it('hides other invoices like missing ones, and forbids even the owner from refunding', async () => {
    const own = await invoice();
    const other = await invoice(otherId);
    await read(own, member).expect(200);
    await read(other, admin).expect(200);
    for (const id of [other, randomUUID()]) {
      const response = await read(id, member);
      expect(response.statusCode).toBe(404);
      expect(response.body.error).toBe('invoice_not_found');
    }
    await refund(own, member).expect(403);
    const unchanged = await read(own, member).expect(200);
    expect(unchanged.body.status).toBe('paid');
  });

  it('rechecks the account after demotion and rejects its token after deletion', async () => {
    const { id, token } = await createAdmin();
    const target = await invoice();
    await read(target, token).expect(200);
    await pool.query("UPDATE accounts SET role = 'member' WHERE id = $1", [id]);
    await refund(target, token).expect(403);
    await pool.query('DELETE FROM accounts WHERE id = $1', [id]);
    const deleted = await refund(target, token).expect(401);
    expect(deleted.body).toEqual({ error: 'invalid_token', requestId: expect.any(String) });
  });
});

describe('POST /invoices', () => {
  const input = { member_email: 'member@billing.test', amount_cents: 4900 };

  it('creates a paid invoice that the member can read and the admin can refund', async () => {
    const { body } = await api
      .post('/invoices')
      .set('Authorization', admin)
      .send(input)
      .expect(201);
    expect(body).toEqual({
      id: expect.any(String),
      member_id: memberId,
      amount_cents: 4900,
      status: 'paid',
    });
    await read(body.id, member).expect(200, body);
    await refund(body.id, admin).expect(201);
  });

  it('requires an admin and an existing member', async () => {
    await api.post('/invoices').send(input).expect(401);
    await api.post('/invoices').set('Authorization', member).send(input).expect(403);
    for (const member_email of ['missing@billing.test', 'admin@billing.test']) {
      await api
        .post('/invoices')
        .set('Authorization', admin)
        .send({ ...input, member_email })
        .expect(404);
    }
  });

  it.each([
    { amount_cents: 0 },
    { amount_cents: 1.5 },
    { amount_cents: 2147483648 },
    { status: 'paid' },
    { member_email: 'bad' },
  ])('rejects invalid input %j', async (fields) => {
    await api
      .post('/invoices')
      .set('Authorization', admin)
      .send({ ...input, ...fields })
      .expect(400);
  });
});

describe('POST /invoices/:id/refund', () => {
  it('rejects invalid IDs, unknown invoices, client-selected amounts and pending invoices', async () => {
    await refund('invalid', admin).expect(400);
    await refund(randomUUID(), admin).expect(404);
    const paid = await invoice();
    await refund(paid, admin).send({ amount_cents: 1 }).expect(400);
    const unchanged = await read(paid, member).expect(200);
    expect(unchanged.body.status).toBe('paid');

    const pendingId = await invoice(memberId, 'pending');
    const pending = await refund(pendingId, admin);
    expect(pending.statusCode).toBe(409);
    expect(pending.body.error).toBe('invoice_unpaid');
  });

  it('never treats rejected request bodies as empty refund requests', async () => {
    const id = await invoice();
    const malformed = await refund(id, admin).type('json').send(`{"password":"${password}"`);
    expect(malformed.statusCode).toBe(400);
    expect(malformed.body).toEqual({ error: 'invalid_request', requestId: expect.any(String) });
    expect(logs()).not.toContain(password);
    await refund(id, admin).type('text').send('amount=1').expect(415);
    await refund(id, admin)
      .send({ value: 'x'.repeat(8192) })
      .expect(413);
    const unchanged = await read(id, member).expect(200);
    expect(unchanged.body.status).toBe('paid');
    await refund(id, admin).send({}).expect(201);
  });

  it('accepts exactly 8 KiB of JSON and rejects one extra byte', async () => {
    const id = await invoice();
    const body = '{}'.padEnd(8192, ' ');
    await refund(id, admin)
      .type('json')
      .send(body + ' ')
      .expect(413);
    await refund(id, admin).type('json').send(body).expect(201);
  });

  it.each([1, 2399, 2_147_483_647])(
    'returns a receipt for %i cents and rejects a retry',
    async (amount) => {
      const id = await invoice(memberId, 'paid', amount);
      const created = await refund(id, admin).expect(201);
      expect(created.body).toEqual({
        id: expect.any(String),
        invoice_id: id,
        amount_cents: amount,
        created_at: expect.any(String),
      });
      const saved = await pool.query('SELECT amount_cents FROM refunds WHERE invoice_id = $1', [
        id,
      ]);
      expect(saved.rows).toEqual([{ amount_cents: amount }]);
      const repeated = await refund(id, admin).expect(409);
      expect(repeated.body).toEqual({ error: 'already_refunded', requestId: expect.any(String) });
    },
  );
});

describe('Concurrent refunds', () => {
  it('refunds two different invoices concurrently without mixing up their amounts', async () => {
    const firstId = await invoice(memberId, 'paid', 1100);
    const secondId = await invoice(otherId, 'paid', 2200);
    const [first, second] = await Promise.all([
      refund(firstId, admin).expect(201),
      refund(secondId, admin).expect(201),
    ]);
    expect(first.body).toMatchObject({ invoice_id: firstId, amount_cents: 1100 });
    expect(second.body).toMatchObject({ invoice_id: secondId, amount_cents: 2200 });
  });

  it('records exactly one full refund by the winning admin when two admins compete', async () => {
    const id = await invoice();
    const secondAdmin = await createAdmin();
    const [first, second] = await Promise.all([refund(id, admin), refund(id, secondAdmin.token)]);
    const [created, conflict] = first.status === 201 ? [first, second] : [second, first];
    const authorId = created === first ? adminId : secondAdmin.id;
    expect(created.status).toBe(201);
    expect(conflict.status).toBe(409);
    expect(created.body).toMatchObject({ invoice_id: id, amount_cents: 2399 });
    expect(conflict.body.error).toBe('already_refunded');

    const result = await pool.query(
      'SELECT id, created_by, amount_cents FROM refunds WHERE invoice_id = $1',
      [id],
    );
    expect(result.rows).toEqual([
      { id: created.body.id, created_by: authorId, amount_cents: 2399 },
    ]);
    const updated = await read(id, member).expect(200);
    expect(updated.body.status).toBe('refunded');
  });
});

describe('Refund rollback', () => {
  it.each([
    {
      failure: 'a rejected refund insert',
      expectedLog: { operation: 'insert_refund' },
      install: 'ALTER TABLE refunds ADD CONSTRAINT stop_insert CHECK (false) NOT VALID',
      remove: 'ALTER TABLE refunds DROP CONSTRAINT stop_insert',
    },
    {
      failure: 'a rejected update',
      expectedLog: { operation: 'update_invoice' },
      install:
        "ALTER TABLE invoices ADD CONSTRAINT stop_update CHECK (status <> 'refunded') NOT VALID",
      remove: 'ALTER TABLE invoices DROP CONSTRAINT stop_update',
    },
    {
      failure: 'a zero-row update',
      expectedLog: { operation: 'update_invoice' },
      install: `CREATE FUNCTION stop_update() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN RETURN NULL; END;
              $$;
              CREATE TRIGGER stop_update BEFORE UPDATE ON invoices
              FOR EACH ROW EXECUTE FUNCTION stop_update()`,
      remove: 'DROP FUNCTION stop_update() CASCADE',
    },
    {
      failure: 'a lost connection during the invoice update',
      expectedLog: { operation: 'rollback', originalOperation: 'update_invoice' },
      // Only the session updating this isolated test table disconnects.
      install: `ALTER TABLE invoices ADD CONSTRAINT disconnect_on_update
                CHECK (pg_terminate_backend(pg_backend_pid())) NOT VALID`,
      remove: 'ALTER TABLE invoices DROP CONSTRAINT disconnect_on_update',
    },
  ])(
    'rolls back $failure, logs only operation names, and allows a retry',
    async ({ install, remove, expectedLog }) => {
      const id = await invoice();
      await pool.query(install);
      try {
        const failed = await refund(id, admin);
        expect(failed.statusCode).toBe(500);
        expect(failed.body).toEqual({ error: 'internal_error', requestId: expect.any(String) });
        expect(logEvent(failed.body.requestId)).toMatchObject({
          ...expectedLog,
          status: 500,
          route: '/invoices/:id/refund',
        });
        const sensitiveValues = [
          'stop_insert',
          'stop_update',
          'disconnect_on_update',
          'terminating connection',
          id,
          admin.slice('Bearer '.length),
          password,
        ];
        for (const hidden of sensitiveValues) {
          expect(logs()).not.toContain(hidden);
        }
        const refunds = await pool.query('SELECT id FROM refunds WHERE invoice_id = $1', [id]);
        expect(refunds.rows).toEqual([]);
        const unchanged = await read(id, member).expect(200);
        expect(unchanged.body.status).toBe('paid');
      } finally {
        await pool.query(remove);
      }
      await refund(id, admin).expect(201);
    },
  );

  it('lets a waiting refund succeed after the first transaction rolls back', async () => {
    const id = await invoice();
    // Sequence increments survive rollback, so only the first update fails.
    await pool.query(`CREATE SEQUENCE refund_attempt;
    ALTER TABLE invoices ADD CONSTRAINT reject_first_refund
    CHECK (status <> 'refunded' OR nextval('refund_attempt') > 1) NOT VALID`);
    const gate = await pool.connect();

    async function countLockRequests() {
      // Both SELECT FOR UPDATE statements acquire this table lock before waiting on the row.
      const locks = await gate.query(`SELECT pid FROM pg_locks
      WHERE relation = 'invoices'::regclass AND mode = 'RowShareLock'
        AND granted AND pid <> pg_backend_pid()`);
      return locks.rowCount;
    }

    async function releaseWhenBothAreWaiting() {
      try {
        await expect.poll(countLockRequests, { timeout: 3000 }).toBe(2);
      } finally {
        await gate.query('ROLLBACK');
      }
    }

    try {
      await gate.query('BEGIN');
      await gate.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [id]);
      const [first, second] = await Promise.all([
        refund(id, admin),
        refund(id, admin),
        releaseWhenBothAreWaiting(),
      ]);

      const [failed, created] = first.status === 500 ? [first, second] : [second, first];
      expect(failed.status).toBe(500);
      expect(logEvent(failed.body.requestId)).toMatchObject({ operation: 'update_invoice' });
      expect(created.status).toBe(201);
      const saved = await pool.query('SELECT id FROM refunds WHERE invoice_id = $1', [id]);
      expect(saved.rows).toEqual([{ id: created.body.id }]);
      const updated = await read(id, member).expect(200);
      expect(updated.body.status).toBe('refunded');
    } finally {
      gate.release(true);
      await pool.query(
        'ALTER TABLE invoices DROP CONSTRAINT reject_first_refund; DROP SEQUENCE refund_attempt',
      );
    }
  });
});
