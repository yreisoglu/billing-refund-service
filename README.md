# Invoice Refund API

An admin creates a paid invoice for a member with `POST /invoices`. Two concurrent refund requests target the same invoice. One receives `201 Created`, the other receives `409 already_refunded`, and PostgreSQL stores one receipt.

This TypeScript and Express 5 API records one full refund per paid invoice in integer EUR cents. It uses synthetic accounts and makes no external payments.

## Run locally

Use Node.js 24, npm and Docker Compose v2 with Docker running. Use a dedicated local database.

```sh
npm ci
npm run setup          # Creates .env with local credentials or keeps the existing file.
npm run verify:local   # Starts PostgreSQL 17, waits for readiness, builds and tests.
npm run schema         # Creates missing tables.
npm run seed           # Resets both demo accounts' roles and passwords.
npm start
```

In a second terminal, run `npm run demo`. Each run creates a fresh €49.00 invoice.

Example output from a local run. Either request can win. The invoice ID and timings change on each run.

```text
INVOICE REFUND — RACE CONDITION DEMO

✓ Member authenticated
✓ Admin authenticated
✓ Invoice created        €49.00
  Invoice ID             366125a7-cdf3-44cc-bc3c-b283825bca0a
✓ Invoice status         PAID

── Authorization ──────────────────────

Member refund            403 FORBIDDEN ✓

── Concurrent Refunds ─────────────────

Sending 2 requests simultaneously...

Request #1    201 CREATED      9ms
Request #2    409 CONFLICT     12ms

── Database Verification ──────────────

Invoice status           REFUNDED
Refund records           1
Total refunded           €49.00
Duplicate refund         PREVENTED

✓ All checks passed
```

The CLI uses one admin token for both requests. It then reads the invoice as the member and checks the status, receipt count and total directly in PostgreSQL. The printed invoice ID now gives `409` on another admin refund. [The integration test](test/integration/api.test.ts#L327-L347) uses **two different admins** and verifies that the single receipt belongs to the winner.

Stop the API with Ctrl+C. `npm run db:down` preserves the volume. Restart with `npm run db:up` and `npm start`. Existing volumes retain their original password. For a fresh copy, set a unique `COMPOSE_PROJECT_NAME` and unused `PGPORT` and `PORT` values in `.env`.

### Local configuration

`npm run setup` generates the following values in `.env` on first use. Keep this file private. If you change a demo password, run `npm run seed` again.

| Variable          | Default     | Purpose                                               |
| ----------------- | ----------- | ----------------------------------------------------- |
| `PORT`            | `3000`      | API port on the loopback interface                    |
| `PGHOST`          | `127.0.0.1` | PostgreSQL host                                       |
| `PGPORT`          | `55491`     | Host port mapped to PostgreSQL port 5432              |
| `PGDATABASE`      | `billing`   | Database name                                         |
| `PGUSER`          | `billing`   | PostgreSQL user                                       |
| `PGPASSWORD`      | Generated   | PostgreSQL password for a new volume                  |
| `JWT_SECRET`      | Generated   | JWT signing key, at least 32 characters               |
| `ADMIN_PASSWORD`  | Generated   | Password for `admin@billing.test`, 12–256 characters  |
| `MEMBER_PASSWORD` | Generated   | Password for `member@billing.test`, 12–256 characters |

## HTTP API

Default URL — `http://127.0.0.1:3000`. Use `member@billing.test` or `admin@billing.test` and the corresponding password from `.env`.

| Endpoint                    | Access and result                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `POST /auth/login`          | JSON `email` and `password`. Successful Argon2id verification returns a 15-minute JWT. Invalid credentials return `401`. |
| `POST /invoices`            | Admin only. [Create a paid invoice](#create-a-paid-invoice) for an existing member. Returns `201`.                       |
| `GET /invoices/:id`         | Owner or admin. Missing and inaccessible invoices share the same `404`.                                                  |
| `POST /invoices/:id/refund` | Admin only. Send no body or `{}`. Missing invoice → `404`. Pending or refunded invoice → `409`.                          |

All invoice routes require `Authorization: Bearer <token>`. Missing or invalid tokens return `401` with `WWW-Authenticate: Bearer`. Invalid UUIDs or refund fields return `400`, oversized JSON `413` and unsupported body types `415`.

### Log in with cURL

Run the following blocks in order in one Bash or Zsh session from the project root while the API is running. Node.js reads the local credentials and extracts JSON fields. The tokens stay in shell variables.

```sh
BASE_URL="http://127.0.0.1:$(node --env-file=.env -p 'process.env.PORT')"

json_field() {
  node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8"))[process.argv[1]]' "$1"
}

login_demo_account() {
  node --env-file=.env -e '
    const role = process.argv[1];
    const password = process.env[role.toUpperCase() + "_PASSWORD"];
    console.log(JSON.stringify({email: role + "@billing.test", password}));
  ' "$1" | curl -fsS "$BASE_URL/auth/login" \
    -H 'Content-Type: application/json' --data-binary @- | json_field token
}

ADMIN_TOKEN=$(login_demo_account admin)
MEMBER_TOKEN=$(login_demo_account member)
```

### Create a paid invoice

Each successful request creates a new invoice. The demo marks it as paid without processing a payment.

```sh
INVOICE=$(curl -fsS "$BASE_URL/invoices" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"member_email":"member@billing.test","amount_cents":4900}')
printf '%s\n' "$INVOICE"
INVOICE_ID=$(printf '%s' "$INVOICE" | json_field id)
```

Example `201 Created` response

```json
{
  "id": "0b11af75-b2c3-45c2-8289-844f461c7504",
  "member_id": "5fad0ad9-b602-4234-923b-c44a0413cf40",
  "amount_cents": 4900,
  "status": "paid"
}
```

Use `id` for `GET /invoices/:id` and `POST /invoices/:id/refund`. The server reads the refund amount from the invoice.

- `400 invalid_input` — Supply only `member_email` and `amount_cents`. Use a valid email and an integer from 1 to 2,147,483,647 EUR cents. The server sets `status`.
- `403 admin_required` — A member cannot create invoices.
- `404 member_not_found` — The email is unknown or belongs to an admin.

### Read and refund the invoice

The member can read the paid invoice. Only the admin can issue the full refund. These requests run sequentially. Use `npm run demo` to exercise concurrent requests.

```sh
INVOICE_URL="$BASE_URL/invoices/$INVOICE_ID"

# 200 with status paid
curl -i "$INVOICE_URL" -H "Authorization: Bearer $MEMBER_TOKEN"

# 403 admin_required
curl -i -X POST "$INVOICE_URL/refund" -H "Authorization: Bearer $MEMBER_TOKEN"

# 201 with a receipt for 4900 cents
curl -i -X POST "$INVOICE_URL/refund" -H "Authorization: Bearer $ADMIN_TOKEN"

# 409 already_refunded
curl -i -X POST "$INVOICE_URL/refund" -H "Authorization: Bearer $ADMIN_TOKEN"

# 200 with status refunded
curl -i "$INVOICE_URL" -H "Authorization: Bearer $MEMBER_TOKEN"
```

## Follow one refund

**Request** — [`buildApp` in src/app.ts](src/app.ts#L31) mounts `/invoices`. [`invoiceRouter` in src/routes/invoice.routes.ts](src/routes/invoice.routes.ts#L23-L32) handles `POST /invoices/:id/refund`.

1. [`jsonBody`](src/middleware/jsonBody.ts) limits JSON to 8 KiB. [`requireAuth`](src/middleware/requireAuth.ts) calls [`AuthService.authenticate`](src/services/auth.service.ts#L25-L33) to verify the JWT and load the current role. A demotion takes effect on the next request.
2. `handleRefundInvoice` [validates](src/schemas/invoice.schema.ts) the UUID and rejects client-supplied refund fields. [`BillingService.refund`](src/services/billing.service.ts#L34-L45) requires an admin before opening a transaction.
3. [`inTransaction`](src/transaction.ts) checks out one PostgreSQL connection. [`lockInvoice`](src/repositories/invoice.repository.ts#L44-L55) locks the row with `FOR UPDATE`. [`fullRefund`](src/services/billing.service.ts#L6-L10) then checks the status and reads the amount from the locked invoice.
4. [`recordRefund`](src/repositories/invoice.repository.ts#L57-L79) inserts the receipt with the admin ID and updates exactly one paid invoice on that connection. Both writes commit together. A waiting request sees `refunded` after commit and can succeed after rollback. [A unique constraint](schema.sql#L17) independently prevents duplicate receipts.

**Response** — After commit, [`handleRefundInvoice` in src/routes/invoice.routes.ts](src/routes/invoice.routes.ts#L31) returns `201` with `id`, `invoice_id`, `amount_cents` and `created_at`. [`errorHandler`](src/middleware/errorHandler.ts#L47-L71) returns `{ error, requestId }` on failure.

### Concurrent refunds

When the transactions overlap, PostgreSQL makes the second transaction wait for the row lock. This example shows request A committing first.

```mermaid
sequenceDiagram
    participant A as Request A
    participant DB as PostgreSQL
    participant B as Request B
    A->>DB: BEGIN
    A->>DB: SELECT invoice FOR UPDATE
    DB-->>A: paid, row locked
    B->>DB: BEGIN
    B->>DB: SELECT same invoice FOR UPDATE
    Note over B,DB: B waits for the row lock
    A->>DB: INSERT refund and UPDATE invoice to refunded
    A->>DB: COMMIT
    DB-->>A: Commit confirmed
    Note over A: 201 Created
    DB-->>B: refunded, row locked
    B->>DB: ROLLBACK
    Note over B: 409 already_refunded
```

## Verification and failure handling

- `npm run test:unit` needs no database. `npm run test:integration` uses isolated PostgreSQL schemas. `npm test` runs both. [CI](.github/workflows/ci.yml) runs `npm run verify` (format, lint, type checking, build and tests), the demo and a runtime dependency audit.
- [Startup](src/config/database.ts#L20-L29) checks read access to required columns. [Shutdown](src/shutdown.ts) allows 10 seconds for requests to finish and the pool to close.
- [Connection loss during an update](test/integration/api.test.ts#L375-L416) leaves the invoice paid. The API discards the connection. Match `requestId` to Pino's `reqId` to trace failed operations without exposing credentials, tokens or raw errors.
- A disconnect during `COMMIT` can leave the outcome uncertain. Check the invoice before retrying. A real payment provider would also require a persistent idempotency key and reconciliation outside the transaction.

## Code review and deployment

Review access control, readability and regression tests. Trace both writes on one connection and verify concurrent requests and rollback. Require passing CI before merging.

For production, use a secret manager, restricted database role, TLS, rate limits and compatible migrations. Skip demo seeding. Check readiness before routing traffic to a versioned build. Monitor errors, latency and lock waits. Restore the previous compatible build if necessary, preserving committed refunds.
