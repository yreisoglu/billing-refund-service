import { constants } from 'node:http2';
import { Pool } from 'pg';
import { databaseOptions } from '../src/config/database.js';
import { demoEnv, type DatabaseEnv } from '../src/config/env.js';
import { reportFailure } from '../src/errors/reportFailure.js';

const DEMO_INVOICE_AMOUNT_CENTS = 4900;

function euros(cents: number) {
  return `€${(cents / 100).toFixed(2)}`;
}

async function newInvoice(baseUrl: string, authorization: string) {
  const response = await fetch(`${baseUrl}/invoices`, {
    method: 'POST',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({
      member_email: 'member@billing.test',
      amount_cents: DEMO_INVOICE_AMOUNT_CENTS,
    }),
  });
  if (response.status !== constants.HTTP_STATUS_CREATED) throw new Error('Invoice creation failed');
  const invoice = await response.json();
  console.log('✓ Invoice created       ', euros(invoice.amount_cents));
  console.log('  Invoice ID            ', invoice.id);
  return invoice.id as string;
}

async function verifyDatabase(env: DatabaseEnv, invoiceId: string) {
  const pool = new Pool(databaseOptions(env));
  try {
    const result = await pool.query<{ status: string; amount_cents: number | null }>(
      `SELECT i.status, r.amount_cents
       FROM invoices i LEFT JOIN refunds r ON r.invoice_id = i.id
       WHERE i.id = $1`,
      [invoiceId],
    );
    const status = result.rows[0]?.status;
    const amounts = result.rows.map((row) => row.amount_cents).filter((amount) => amount !== null);
    const total = amounts.reduce((sum, amount) => sum + amount, 0);
    console.log('Invoice status          ', status?.toUpperCase());
    console.log('Refund records          ', amounts.length);
    console.log('Total refunded          ', euros(total));
    if (status !== 'refunded' || amounts.length !== 1 || total !== DEMO_INVOICE_AMOUNT_CENTS) {
      throw new Error('Unexpected database state');
    }
    console.log('Duplicate refund         PREVENTED');
  } finally {
    await pool.end();
  }
}

async function login(baseUrl: string, role: 'admin' | 'member', password: string) {
  const email = `${role}@billing.test`;
  const response = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error('Login failed');

  const { token } = await response.json();
  console.log(role === 'member' ? '✓ Member authenticated' : '✓ Admin authenticated');
  return `Bearer ${token}`;
}

async function checkInvoice(
  invoiceUrl: string,
  authorization: string,
  expected: 'paid' | 'refunded',
) {
  const response = await fetch(invoiceUrl, { headers: { authorization } });
  if (!response.ok) throw new Error('Invoice read failed');

  const invoice = await response.json();
  if (invoice.status !== expected || invoice.amount_cents !== DEMO_INVOICE_AMOUNT_CENTS) {
    throw new Error('Unexpected invoice state');
  }
  if (expected === 'paid') console.log('✓ Invoice status         PAID');
}

function refund(invoiceUrl: string, authorization: string) {
  return fetch(`${invoiceUrl}/refund`, { method: 'POST', headers: { authorization } });
}

async function checkMemberCannotRefund(invoiceUrl: string, member: string) {
  const response = await refund(invoiceUrl, member);
  const { error } = await response.json();
  if (response.status !== constants.HTTP_STATUS_FORBIDDEN || error !== 'admin_required') {
    throw new Error('Expected an admin-only refund');
  }
  console.log('Member refund            403 FORBIDDEN ✓');
}

async function checkConcurrentRefunds(invoiceUrl: string, admin: string) {
  console.log('Sending 2 requests simultaneously...\n');
  const attempts = await Promise.all(
    [1, 2].map(async () => {
      const start = performance.now();
      const response = await refund(invoiceUrl, admin);
      const body = await response.json();
      return {
        status: response.status,
        label: response.statusText.toUpperCase(),
        body,
        ms: Math.round(performance.now() - start),
      };
    }),
  );
  attempts.forEach(({ status, label, ms }, index) => {
    console.log(`Request #${index + 1}    ${status} ${label.padEnd(12)} ${ms}ms`);
  });
  const created = attempts.find((r) => r.status === constants.HTTP_STATUS_CREATED);
  const conflict = attempts.find((r) => r.status === constants.HTTP_STATUS_CONFLICT);
  if (
    created?.body.amount_cents !== DEMO_INVOICE_AMOUNT_CENTS ||
    conflict?.body.error !== 'already_refunded'
  ) {
    throw new Error('Unexpected refund outcome');
  }
}

async function demo() {
  let stage = 'Demo configuration';
  try {
    const env = demoEnv.parse(process.env);
    const baseUrl = `http://127.0.0.1:${env.PORT}`;

    console.log('\nINVOICE REFUND — RACE CONDITION DEMO\n');
    stage = 'Member login';
    const member = await login(baseUrl, 'member', env.MEMBER_PASSWORD);
    stage = 'Admin login';
    const admin = await login(baseUrl, 'admin', env.ADMIN_PASSWORD);

    stage = 'Demo invoice creation';
    const invoiceId = await newInvoice(baseUrl, admin);
    const invoiceUrl = `${baseUrl}/invoices/${invoiceId}`;

    stage = 'Member read of paid invoice';
    await checkInvoice(invoiceUrl, member, 'paid');
    console.log('\n── Authorization ──────────────────────\n');
    stage = 'Member refund permission check';
    await checkMemberCannotRefund(invoiceUrl, member);
    console.log('\n── Concurrent Refunds ─────────────────\n');
    stage = 'Concurrent admin refunds';
    await checkConcurrentRefunds(invoiceUrl, admin);
    stage = 'Member read of refunded invoice';
    await checkInvoice(invoiceUrl, member, 'refunded');

    console.log('\n── Database Verification ──────────────\n');
    stage = 'Database verification';
    await verifyDatabase(env, invoiceId);
    console.log('\n✓ All checks passed\n');
  } catch (error) {
    reportFailure(error, stage);
  }
}

await demo();
