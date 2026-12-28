import { randomUUID } from 'node:crypto';
import { constants } from 'node:http2';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { ApplicationError } from '../errors/applicationError.js';
import { DatabaseError } from '../errors/databaseError.js';

const statusByReason = {
  route_not_found: constants.HTTP_STATUS_NOT_FOUND,
  invalid_credentials: constants.HTTP_STATUS_UNAUTHORIZED,
  invalid_token: constants.HTTP_STATUS_UNAUTHORIZED,
  admin_required: constants.HTTP_STATUS_FORBIDDEN,
  member_not_found: constants.HTTP_STATUS_NOT_FOUND,
  invoice_not_found: constants.HTTP_STATUS_NOT_FOUND,
  invoice_unpaid: constants.HTTP_STATUS_CONFLICT,
  already_refunded: constants.HTTP_STATUS_CONFLICT,
};

function isClientError(error: unknown): error is Error & { statusCode: number } {
  return (
    error instanceof Error &&
    'statusCode' in error &&
    typeof error.statusCode === 'number' &&
    error.statusCode >= constants.HTTP_STATUS_BAD_REQUEST &&
    error.statusCode < constants.HTTP_STATUS_INTERNAL_SERVER_ERROR
  );
}

function publicError(error: unknown) {
  if (error instanceof ApplicationError) {
    return { status: statusByReason[error.code], code: error.code };
  }
  if (error instanceof ZodError) {
    return { status: constants.HTTP_STATUS_BAD_REQUEST, code: 'invalid_input' };
  }
  if (isClientError(error)) {
    return { status: error.statusCode, code: 'invalid_request' };
  }
  return { status: constants.HTTP_STATUS_INTERNAL_SERVER_ERROR, code: 'internal_error' };
}

export const notFound: RequestHandler = () => {
  throw new ApplicationError('route_not_found');
};

export function errorHandler(log: Logger): ErrorRequestHandler {
  return (error: unknown, request, response, _next) => {
    const { status, code } = publicError(error);
    const requestId = randomUUID();
    const databaseError = error instanceof DatabaseError ? error : undefined;
    // An unmatched URL can contain private data, so log only a registered route template.
    const route = request.route && request.baseUrl + request.route.path;
    const fields = {
      reqId: requestId,
      route,
      status,
      code,
      operation: databaseError?.operation,
      originalOperation: databaseError?.originalOperation,
    };

    if (status >= constants.HTTP_STATUS_INTERNAL_SERVER_ERROR) {
      log.error(fields, 'Request failed');
    } else {
      log.warn(fields, 'Request rejected');
    }

    if (code === 'invalid_token') response.set('WWW-Authenticate', 'Bearer');
    response.status(status).json({ error: code, requestId });
  };
}
