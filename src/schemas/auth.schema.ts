import { z } from 'zod';

export const MAX_PASSWORD_LENGTH = 256;

export const loginBody = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});
export type LoginCredentials = z.infer<typeof loginBody>;

export const tokenClaims = z.object({ sub: z.uuid(), exp: z.number() });
