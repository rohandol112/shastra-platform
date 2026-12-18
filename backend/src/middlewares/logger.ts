import type { Context, Next } from 'hono';
import { logger } from '../utils/logger';

export const requestLogger = async (c: Context, next: Next) => {
  const reqId = c.get('reqId');
  const method = c.req.method;
  const url = c.req.url;

  logger.info({ reqId, method, url }, 'Incoming request');

  const start = Date.now();
  await next();
  const ms = Date.now() - start;

  logger.info({ reqId, method, url, status: c.res.status, duration: ms }, 'Request completed');
};
