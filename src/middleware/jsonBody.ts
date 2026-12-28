import { constants } from 'node:http2';
import { json, type RequestHandler } from 'express';

class UnsupportedMediaTypeError extends Error {
  readonly statusCode = constants.HTTP_STATUS_UNSUPPORTED_MEDIA_TYPE;
}

const parseJson = json({ limit: '8kb', strict: false });

export const jsonBody: RequestHandler = (request, response, next) => {
  const transferEncoding = request.headers['transfer-encoding'];
  const contentLength = Number(request.headers['content-length']);
  const hasBody = Boolean(transferEncoding) || contentLength > 0;

  if (hasBody && !request.is('application/json')) {
    throw new UnsupportedMediaTypeError();
  }
  parseJson(request, response, next);
};
