import type { Request, RequestHandler } from 'express';
import type { AuthService } from '../services/auth.service.js';
import type { Actor } from '../types/billing.types.js';

export type AuthenticatedHandler = RequestHandler<
  Request['params'],
  unknown,
  unknown,
  Request['query'],
  { actor: Actor }
>;

function extractBearerToken(header: string | undefined) {
  if (!header) return undefined;

  const match = /^Bearer +(\S+)$/i.exec(header);
  return match?.[1];
}

export function requireAuth(authService: AuthService): AuthenticatedHandler {
  return async (request, response, next) => {
    const token = extractBearerToken(request.get('authorization'));

    response.locals.actor = await authService.authenticate(token);

    next();
  };
}
