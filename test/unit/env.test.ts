import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { serverEnv } from '../../src/config/env.js';

const validEnv = {
  PGHOST: 'localhost',
  PGPORT: '5432',
  PGUSER: 'test',
  PGPASSWORD: randomUUID(),
  PGDATABASE: 'test',
  PORT: '3000',
  JWT_SECRET: randomUUID(),
};

it('parses database and server ports as numbers', () => {
  const env = serverEnv.parse(validEnv);
  expect(env.PORT).toBe(3000);
  expect(env.PGPORT).toBe(5432);
});

it.each([
  ['PGHOST', ''],
  ['PGPASSWORD', undefined],
  ['PGPORT', 'invalid'],
  ['PORT', '0'],
  ['PORT', '65536'],
  ['PORT', '1.5'],
  ['JWT_SECRET', undefined],
  ['JWT_SECRET', 'x'.repeat(31)],
] as const)('rejects invalid %s (%s)', (key, value) => {
  const result = serverEnv.safeParse({ ...validEnv, [key]: value });
  expect(result.error?.issues.map((issue) => issue.path)).toEqual([[key]]);
});
