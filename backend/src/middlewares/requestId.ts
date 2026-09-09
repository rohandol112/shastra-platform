import { v4 as uuidv4 } from 'uuid';
import type { Context, Next } from 'hono';

export const requestId = async (c: Context, next: Next) => {
  const reqId = c.req.header('X-Request-Id') || uuidv4();
  c.set('reqId', reqId);
  await next();
  c.res.headers.set('X-Request-Id', reqId);
};
