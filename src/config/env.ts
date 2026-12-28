import { z } from 'zod';
import { MAX_PASSWORD_LENGTH } from '../schemas/auth.schema.js';

const port = z.coerce.number().int().min(1).max(65535);
const required = z.string().min(1);
const password = z.string().min(12).max(MAX_PASSWORD_LENGTH);

export const databaseEnv = z.object({
  PGHOST: required,
  PGPORT: port,
  PGUSER: required,
  PGPASSWORD: required,
  PGDATABASE: required,
});
export type DatabaseEnv = z.infer<typeof databaseEnv>;

export const serverEnv = databaseEnv.extend({ PORT: port, JWT_SECRET: z.string().min(32) });
export const seedEnv = databaseEnv.extend({ ADMIN_PASSWORD: password, MEMBER_PASSWORD: password });
export const demoEnv = seedEnv.extend({ PORT: port });
