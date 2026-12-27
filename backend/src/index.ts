// env MUST be the first import so every other module sees a loaded process.env
import { env } from './config/env';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { serve } from '@hono/node-server';
import db from './config/db';
import { logger } from './utils/logger';
import { globalErrorHandler } from './utils/errorHandler';
import { requestId } from './middlewares/requestId';
import { requestLogger } from './middlewares/logger';

import { adminAuthRoutes } from './routes/adminAuthRoutes';
import { adminUserRoutes } from './routes/adminUserRoutes';
import { adminProblemRoutes } from './routes/adminProblemRoutes';
import { adminContestRoutes } from './routes/adminContestRoutes';
import { adminSubmissionRoutes } from './routes/adminSubmissionRoutes';
import { adminAnalyticsRoutes } from './routes/adminAnalyticsRoutes';
import { adminEditorialRoutes } from './routes/adminEditorialRoutes';
import { adminCollegeRoutes } from './routes/adminCollegeRoutes';
import { plagiarismRoutes } from './routes/plagiarismRoutes';
import { adminAptitudeRoutes } from './routes/adminAptitudeRoutes';

import { portalAuthRoutes } from './routes/portalAuthRoutes';
import { portalUserRoutes } from './routes/portalUserRoutes';
import { portalProblemRoutes } from './routes/portalProblemRoutes';
import { portalContestRoutes } from './routes/portalContestRoutes';
import { portalSubmissionRoutes } from './routes/portalSubmissionRoutes';
import { portalEditorialRoutes } from './routes/portalEditorialRoutes';
import { portalLeaderboardRoutes } from './routes/portalLeaderboardRoutes';
import { gmailSyncRoutes } from './routes/gmailSyncRoutes';
import { portalAptitudeRoutes } from './routes/portalAptitudeRoutes';
import { portalAiRoutes } from './routes/aiAssistantRoutes';
import { portalPromptRoutes } from './routes/portalPromptRoutes';
import { portalAssessmentRoutes } from './routes/portalAssessmentRoutes';

import { webSocketService } from './services/websocket/webSocketService';
import { startGmailSyncCron } from './services/gmailSyncCron';
import { startPromptEvaluationWorker } from './services/prompt/promptJudgingService';

import { mediaRoutes } from './routes/mediaRoutes';

const app = new Hono();

app.use('*', requestId);
app.use('*', requestLogger);

// Auth is Bearer-token only (no cookies), so a wildcard origin is safe and
// avoids the invalid wildcard+credentials combination browsers reject.
app.use(
  '*',
  cors({
    origin: (origin) => {
      if (!origin) return '*';
      if (env.corsOrigins.includes(origin) || env.corsOrigins.includes('*')) return origin;
      if (!env.isProduction) return origin;
      return null;
    },
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  })
);

// Root landing route for browser verification
app.get('/', (c) =>
  c.json({
    name: 'Coding Platform & Aptitude Engine API',
    status: 'ONLINE',
    version: '1.0.0',
    endpoints: {
      health: '/health',
      readiness: '/health/ready',
      apiPrefix: '/api',
    },
  })
);

// Liveness: process is up
app.get('/health', (c) => c.json({ status: 'OK', message: 'Server is running', version: 'deploy-test-1' }));

// Readiness: database actually reachable
app.get('/health/ready', async (c) => {
  try {
    await db.raw('SELECT 1');
    return c.json({ status: 'OK', database: 'connected' });
  } catch {
    return c.json({ status: 'ERROR', database: 'unreachable' }, 503);
  }
});

// All API routes live on one sub-app, mounted twice: at /api (direct calls,
// old clients) and /backend/api (Next.js same-origin proxy keeps the prefix
// when BACKEND_URL points at the bare origin — support both to be safe).
const api = new Hono();

const corsMiddleware = cors({
  origin: (origin) => {
    if (!origin) return '*';
    if (env.corsOrigins.includes(origin) || env.corsOrigins.includes('*')) return origin;
    if (!env.isProduction) return origin;
    return null;
  },
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
});

api.use('*', corsMiddleware);

api.route('/dashboard/auth', adminAuthRoutes);
api.route('/dashboard/users', adminUserRoutes);
api.route('/dashboard/problems', adminProblemRoutes);
api.route('/dashboard/contests', adminContestRoutes);
api.route('/dashboard/submissions', adminSubmissionRoutes);
api.route('/dashboard/analytics', adminAnalyticsRoutes);
api.route('/dashboard/editorials', adminEditorialRoutes);
api.route('/dashboard/colleges', adminCollegeRoutes);
api.route('/dashboard/plagiarism', plagiarismRoutes);
api.route('/dashboard/aptitude', adminAptitudeRoutes);

api.route('/portal/auth', portalAuthRoutes);
api.route('/portal/users', portalUserRoutes);
api.route('/portal/problems', portalProblemRoutes);
api.route('/portal/contests', portalContestRoutes);
api.route('/portal/submissions', portalSubmissionRoutes);
api.route('/portal/editorials', portalEditorialRoutes);
api.route('/portal/leaderboard', portalLeaderboardRoutes);
api.route('/portal/gmail-sync', gmailSyncRoutes);
api.route('/portal/aptitude', portalAptitudeRoutes);
api.route('/portal/ai', portalAiRoutes);
api.route('/portal/prompt', portalPromptRoutes);
api.route('/portal/assessment', portalAssessmentRoutes);
api.route('/media', mediaRoutes);

app.route('/api', api);
app.route('/backend/api', api);

app.onError(globalErrorHandler);
app.notFound((c) => c.json({ success: false, message: 'Route not found', code: 'NOT_FOUND' }, 404));

// Last-resort process guards. Per-request errors are handled by app.onError;
// these stop a stray unhandled rejection/exception (e.g. a floating promise
// in Kafka/Redis/Judge0 code) from killing the whole server for everyone.
process.on('unhandledRejection', (reason) => {
  logger.error(
    { err: reason instanceof Error ? { message: reason.message, stack: reason.stack } : String(reason) },
    'Unhandled promise rejection'
  );
});
process.on('uncaughtException', (err) => {
  logger.error({ err: { message: err.message, stack: err.stack } }, 'Uncaught exception');
});

const server = serve({ fetch: app.fetch, port: env.port, hostname: '0.0.0.0' }, (info) => {
  logger.info({ port: info.port, env: env.nodeEnv }, '🚀 Server started');
});

// WebSocket push is best-effort — a failure here must never take the API down.
webSocketService
  .initialize(server as never)
  .catch((err: Error) => logger.warn({ err: err.message }, 'WebSocket initialization failed; realtime push disabled'));

// Background cron: sync Gmail → Calendar for all connected users.
startGmailSyncCron()
  .catch((err: Error) => logger.warn({ err: err.message }, 'Gmail sync cron failed to start'));

// Prompt final evaluations are durable Postgres jobs. Running a small poller
// in the API keeps the single-process/local deployment useful; dedicated
// `npm run worker` replicas can run the same poller safely via SKIP LOCKED.
if (env.assessmentWorkerEnabled) {
  void startPromptEvaluationWorker().catch((err: Error) =>
    logger.warn({ err: err.message }, 'Prompt evaluation worker failed to start'),
  );
}

// Graceful shutdown: stop accepting connections, then release the DB pool.
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down gracefully');
  server.close(() => {
    db.destroy()
      .catch(() => {})
      .finally(() => process.exit(0));
  });
  // Force exit if connections refuse to drain
  setTimeout(() => process.exit(1), 15_000).unref();
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

export default app;
