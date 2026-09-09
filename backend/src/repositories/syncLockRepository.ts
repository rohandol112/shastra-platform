import db from '../config/db';

/**
 * Distributed lease, so exactly one instance runs a given background job.
 *
 * Correctness rests on a single atomic statement: the INSERT ... ON CONFLICT
 * DO UPDATE only takes the row when the existing lease has already expired.
 * Two replicas racing therefore resolve in the database, not in application
 * code — the loser's UPDATE matches zero rows and it simply skips the tick.
 */
export class SyncLockRepository {
  /**
   * Try to take (or renew) a lease.
   *
   * @returns true if this holder now owns the lease.
   */
  async acquire(name: string, holder: string, ttlSeconds: number): Promise<boolean> {
    const { rows } = await db.raw(
      `INSERT INTO sync_locks (name, holder, "lockedAt", "expiresAt")
       VALUES (?, ?, NOW(), NOW() + (? * INTERVAL '1 second'))
       ON CONFLICT (name) DO UPDATE SET
         holder      = EXCLUDED.holder,
         "lockedAt"  = EXCLUDED."lockedAt",
         "expiresAt" = EXCLUDED."expiresAt"
       WHERE sync_locks."expiresAt" < NOW()
          OR sync_locks.holder = EXCLUDED.holder
       RETURNING name`,
      [name, holder, ttlSeconds]
    );
    return rows.length > 0;
  }

  /** Extend a lease we already hold — for runs that outlive the initial TTL. */
  async renew(name: string, holder: string, ttlSeconds: number): Promise<boolean> {
    const { rowCount } = await db.raw(
      `UPDATE sync_locks
       SET "expiresAt" = NOW() + (? * INTERVAL '1 second')
       WHERE name = ? AND holder = ?`,
      [ttlSeconds, name, holder]
    );
    return (rowCount ?? 0) > 0;
  }

  /**
   * Release a lease. Scoped to the holder so a slow instance whose lease already
   * expired and was taken by another cannot release someone else's lock.
   */
  async release(name: string, holder: string): Promise<void> {
    await db.raw(`DELETE FROM sync_locks WHERE name = ? AND holder = ?`, [name, holder]);
  }
}

export default new SyncLockRepository();
