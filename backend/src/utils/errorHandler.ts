import type { Context } from 'hono';
import { logger } from './logger';
import { internal500 } from '../types/response';
import { env } from '../config/env';

// Last line of defense for anything a controller/service throws (DB down,
// programmer error, upstream timeout). Logs the full error with the request
// id, but NEVER leaks internals to the client in production.
export function globalErrorHandler(err: Error, c: Context) {
  logger.error(
    {
      reqId: c.get('reqId'),
      err: { message: err.message, stack: err.stack, name: err.name },
      method: c.req.method,
      url: c.req.url,
    },
    'Unhandled error'
  );

  return c.json(
    {
      ...internal500,
      // Stack traces only outside production — never expose them publicly.
      error: env.isProduction ? undefined : err.message,
    },
    500
  );
}
