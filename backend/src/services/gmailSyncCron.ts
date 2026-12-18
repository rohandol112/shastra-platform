import crypto from 'crypto';
import os from 'os';
import cron from 'node-cron';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import googleTokenRepository from '../repositories/googleTokenRepository';
import syncLockRepository from '../repositories/syncLockRepository';
import { gmailSyncOrchestrator } from './gmailSyncOrchestrator';

let task: ReturnType<typeof cron.schedule> | null = null;
let running = false;

const LOCK_NAME = 'gmail-sync-cron';

/**
 * Identifies THIS process as the lease holder. Includes a random suffix so two
 * containers with the same hostname (a scaled service) still get distinct ids.
 */
const INSTANCE_ID = `${os.hostname()}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;

/**
 * Start the background cron that syncs Gmail → Calendar for all connected
 * users. Runs every N minutes (configurable via GMAIL_SYNC_INTERVAL_MINUTES).
 *
 * Called once at server startup, same pattern as webSocketService.initialize.
 * Best-effort — failures here never crash the API.
 */
export async function startGmailSyncCron(): Promise<void> {
  if (!env.googleConfigured) {
    logger.warn('Google OAuth is not configured; Gmail sync cron not started');
    return;
  }

  // The minute field only accepts 0-59, so `*/60` (or any misconfigured larger
  // value) produced an invalid expression and silently disabled background sync
  // altogether. Clamp instead, and fall back to an hourly expression at 60+.
  const requested = Number.isFinite(env.gmailSyncIntervalMinutes) ? env.gmailSyncIntervalMinutes : 15;
  const interval = Math.max(1, Math.floor(requested));

  const expression =
    interval >= 60
      ? `0 */${Math.min(23, Math.floor(interval / 60))} * * *`
      : `*/${interval} * * * *`;

  if (!cron.validate(expression)) {
    logger.warn({ expression }, 'Invalid cron expression for Gmail sync');
    return;
  }

  // Lease outlives one run by a wide margin so a slow pass isn't stolen
  // mid-flight, but still expires promptly enough that a crashed instance
  // doesn't block the next tick for long.
  const leaseSeconds = Math.max(interval * 60 * 2, 300);

  task = cron.schedule(expression, async () => {
    // Cheap local guard first — avoids a pointless DB round trip when this same
    // process is still busy.
    if (running) {
      logger.info('Gmail sync cron still running from the previous tick; skipping');
      return;
    }

    // Cross-instance guard. Without it, every replica ran the full sweep: each
    // user synced N times per tick, N× the Gmail quota and Groq spend, and
    // concurrent writers racing on the same rows.
    const acquired = await syncLockRepository
      .acquire(LOCK_NAME, INSTANCE_ID, leaseSeconds)
      .catch((err) => {
        logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Could not acquire sync lease');
        return false;
      });

    if (!acquired) {
      logger.info('Gmail sync lease held by another instance; skipping this tick');
      return;
    }

    running = true;
    logger.info({ instance: INSTANCE_ID }, 'Gmail sync cron triggered');

    try {
      const connectedUsers = await googleTokenRepository.findAllConnected();

      if (connectedUsers.length === 0) {
        logger.info('No connected Gmail accounts; skipping cron run');
        return;
      }

      logger.info({ count: connectedUsers.length }, 'Running Gmail sync for connected users');

      for (const tokenRow of connectedUsers) {
        try {
          const result = await gmailSyncOrchestrator.syncForUser(tokenRow.userId, { force: true });
          if (result.success) {
            logger.info(
              { userId: tokenRow.userId, stats: result.data },
              'Gmail sync completed for user'
            );
          } else {
            logger.warn(
              { userId: tokenRow.userId, error: result.message },
              'Gmail sync failed for user'
            );
          }
        } catch (err) {
          // Per-user error: log and continue with the next user.
          logger.error(
            { userId: tokenRow.userId, err: err instanceof Error ? err.message : String(err) },
            'Gmail sync cron error for user'
          );
        }
      }
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Gmail sync cron: failed to fetch connected users'
      );
    } finally {
      running = false;
      // Release explicitly rather than waiting for expiry, so the next tick can
      // start on time even if this run finished early.
      await syncLockRepository
        .release(LOCK_NAME, INSTANCE_ID)
        .catch((err) => logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Failed to release sync lease'));
    }
  });

  logger.info({ intervalMinutes: interval, expression }, 'Gmail sync cron started');
}

/**
 * Stop the background cron (used during graceful shutdown or testing).
 */
export function stopGmailSyncCron(): void {
  if (task) {
    task.stop();
    task = null;
    logger.info('Gmail sync cron stopped');
  }
}
