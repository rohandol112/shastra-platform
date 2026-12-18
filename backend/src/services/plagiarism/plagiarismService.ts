import { randomUUID } from 'crypto';
import db from '../../config/db';
import { env } from '../../config/env';
import { errorCodes, errorMessages } from '../../constants/messages';
import { fail, ok, type ServiceResult } from '../../types/serviceResult';
import { logger } from '../../utils/logger';
import { canManageCollegeResource, canManageOwnedResource, isGlobalAdmin, type AuthorizationUser } from '../../utils/authorization';
import { redisService } from '../external/redisService';
import { fingerprint, compareFingerprints, type Fingerprint } from './fingerprint';

// A pair is only worth a report above this structural similarity, and only when
// enough shared fingerprints back it (guards against tiny snippets colliding).
const SIMILARITY_THRESHOLD = Number(env.plagiarismThreshold ?? 60);
const MIN_SHARED = 5;
const MIN_TOKENS = 40; // submissions shorter than this are too small to judge
const JOB_TTL = 7200; // 2h — big contests can take a while

// Boilerplate suppression: with enough submissions we can tell which
// fingerprints are near-universal (shared includes, main signatures, standard
// idioms) and drop them so two independent correct solutions don't look copied.
// Only kicks in above this many submissions, so it never nukes the shared
// fingerprints of a genuine copy in a small set.
const BOILERPLATE_MIN_CANDIDATES = 12;
const BOILERPLATE_DF_RATIO = 0.85;

interface CandidateSub {
  submissionId: string;
  userId: string;
  username: string;
  code: string;
  score: number;
  createdAt: string;
  fp: Fingerprint;
}

async function canAccessContest(user: AuthorizationUser, contestId: string): Promise<boolean> {
  if (isGlobalAdmin(user)) return true;
  const { rows } = await db.raw(
    `SELECT creator."collegeId" AS "creatorCollegeId"
     FROM contests c
     LEFT JOIN users creator ON creator.id = c."createdBy"
     WHERE c.id = ?`,
    [contestId]
  );
  return rows.length > 0 && canManageOwnedResource(user, rows[0].creatorCollegeId);
}

async function canAccessReport(user: AuthorizationUser, reportId: string): Promise<boolean> {
  if (isGlobalAdmin(user)) return true;
  const { rows } = await db.raw(
    `SELECT r."contestId", p."collegeId" AS "problemCollegeId",
            creator."collegeId" AS "creatorCollegeId"
     FROM "plagiarismReports" r
     JOIN problems p ON p.id = r."problemId"
     LEFT JOIN contests c ON c.id = r."contestId"
     LEFT JOIN users creator ON creator.id = c."createdBy"
     WHERE r.id = ?`,
    [reportId]
  );
  if (rows.length === 0) return false;
  const report = rows[0];
  return (
    canManageCollegeResource(user, report.problemCollegeId) &&
    (!report.contestId || canManageOwnedResource(user, report.creatorCollegeId))
  );
}

async function canScanContestProblems(user: AuthorizationUser, contestId: string): Promise<boolean> {
  if (isGlobalAdmin(user)) return true;
  const { rows } = await db.raw(
    `SELECT DISTINCT p."collegeId"
     FROM "contestProblems" cp
     JOIN problems p ON p.id = cp."problemId"
     WHERE cp."contestId" = ?`,
    [contestId]
  );
  return rows.every((row: any) => canManageCollegeResource(user, row.collegeId));
}

/**
 * On-demand, staff-triggered batch scan for one contest. Compares every pair of
 * DIFFERENT users' best non-zero-scoring submission per problem and writes
 * similarity reports. Runs as an async job (Redis-backed) so it never blocks a
 * request and the UI can show progress. Deliberately NOT run during live
 * judging — it's a one-time pass to control CPU while contests are live.
 */
async function runContestScan(jobId: string, userId: string, contestId: string): Promise<void> {
  const store = (result: unknown) =>
    redisService.setRunResult(jobId, { userId, status: 'DONE', result, createdAt: Date.now() }, JOB_TTL);
  const storeProgress = (done: number, total: number, reportsCreated: number) =>
    redisService.setRunResult(
      jobId,
      { userId, status: 'PENDING', result: null, createdAt: Date.now(), progress: { done, total, reportsCreated } },
      JOB_TTL
    );

  try {
    const { rows: problems } = await db.raw(
      `SELECT "problemId" FROM "contestProblems" WHERE "contestId" = ? ORDER BY "orderIndex" ASC`,
      [contestId]
    );
    if (problems.length === 0) {
      await store({ status: 'COMPLETED', reportsCreated: 0, problemsScanned: 0, note: 'Contest has no problems.' });
      return;
    }

    let reportsCreated = 0;
    let comparisons = 0;

    for (let pi = 0; pi < problems.length; pi++) {
      const problemId = problems[pi].problemId;
      await storeProgress(pi, problems.length, reportsCreated);

      // Best NON-ZERO-scoring submission per user for this problem in this
      // contest (accepted or partial). One row per user — the highest score,
      // newest on ties.
      const { rows: subs } = await db.raw(
        `SELECT DISTINCT ON (s."userId") s.id as "submissionId", s."userId", s.code, s.score, s."createdAt",
                u.username
         FROM submissions s
         JOIN users u ON u.id = s."userId"
         WHERE s."contestId" = ? AND s."problemId" = ? AND COALESCE(s.score, 0) > 0
         ORDER BY s."userId", s.score DESC, s."createdAt" DESC`,
        [contestId, problemId]
      );

      const candidates: CandidateSub[] = subs
        .map((r: any) => ({ ...r, fp: fingerprint(r.code) }))
        .filter((c: CandidateSub) => c.fp.tokenCount >= MIN_TOKENS);

      // Drop near-universal (boilerplate) fingerprints when the sample is big
      // enough to be sure they're common rather than a shared copy.
      if (candidates.length >= BOILERPLATE_MIN_CANDIDATES) {
        const df = new Map<string, number>();
        for (const c of candidates) for (const h of c.fp.lines.keys()) df.set(h, (df.get(h) ?? 0) + 1);
        const cutoff = Math.ceil(candidates.length * BOILERPLATE_DF_RATIO);
        const common: string[] = [];
        for (const [h, count] of df) if (count >= cutoff) common.push(h);
        if (common.length > 0) {
          for (const c of candidates) for (const h of common) c.fp.lines.delete(h);
        }
      }

      for (let i = 0; i < candidates.length; i++) {
        for (let j = i + 1; j < candidates.length; j++) {
          comparisons++;
          // Yield to the event loop periodically so a big O(N²) scan (2k users
          // ≈ 2M pairs/problem) never freezes the single Node process.
          if (comparisons % 5000 === 0) {
            await new Promise((r) => setImmediate(r));
            await storeProgress(pi, problems.length, reportsCreated);
          }
          const a = candidates[i];
          const b = candidates[j];
          const match = compareFingerprints(a.fp, b.fp);
          if (match.similarity < SIMILARITY_THRESHOLD || match.sharedCount < MIN_SHARED) continue;

          // suspect = later submitter, source = earlier
          const [suspect, source, linesSuspect, linesSource] =
            new Date(a.createdAt) >= new Date(b.createdAt)
              ? [a, b, match.matchedLinesA, match.matchedLinesB]
              : [b, a, match.matchedLinesB, match.matchedLinesA];

          await db.raw(
            `INSERT INTO "plagiarismReports"
               ("problemId", "contestId", "userAId", "userBId", "submissionAId", "submissionBId",
                similarity, "fingerprintScore", "matchedLinesA", "matchedLinesB", status, "detectedAt")
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', NOW())
             ON CONFLICT ("problemId", "userAId", "userBId")
             DO UPDATE SET similarity = EXCLUDED.similarity,
                           "fingerprintScore" = EXCLUDED."fingerprintScore",
                           "submissionAId" = EXCLUDED."submissionAId",
                           "submissionBId" = EXCLUDED."submissionBId",
                           "matchedLinesA" = EXCLUDED."matchedLinesA",
                           "matchedLinesB" = EXCLUDED."matchedLinesB",
                           "detectedAt" = NOW()
             WHERE "plagiarismReports".status = 'PENDING'`,
            [
              problemId,
              contestId,
              suspect.userId,
              source.userId,
              suspect.submissionId,
              source.submissionId,
              match.similarity,
              match.similarity,
              JSON.stringify(linesSuspect),
              JSON.stringify(linesSource),
            ]
          );
          reportsCreated++;
        }
      }
    }

    await store({ status: 'COMPLETED', reportsCreated, problemsScanned: problems.length, comparisons });
  } catch (err) {
    logger.error({ jobId, contestId, err: err instanceof Error ? err.message : String(err) }, 'plagiarism scan failed');
    await store({ status: 'FAILED', error: 'Scan failed. Please try again.' });
  } finally {
    await redisService.releaseLock(`plagiarism:scan:${contestId}`);
  }
}

export const plagiarismService = {
  /** Kick off an async scan of a contest. Returns a jobId to poll. */
  async scanContest(contestId: string, user: AuthorizationUser): Promise<ServiceResult<unknown>> {
    const { rows: contests } = await db.raw(`SELECT id FROM contests WHERE id = ?`, [contestId]);
    if (contests.length === 0) return fail(errorCodes.contestNotFound, errorMessages[errorCodes.contestNotFound]);
    if (!(await canAccessContest(user, contestId)) || !(await canScanContestProblems(user, contestId))) {
      return fail(errorCodes.forbidden, 'You are not authorized to scan this contest.');
    }

    // One scan per contest at a time — a second trigger while one is running
    // would double the CPU and race on the same reports. Released in the job's
    // finally (or by the lock's TTL if the process dies mid-scan).
    const locked = await redisService.acquireLock(`plagiarism:scan:${contestId}`, JOB_TTL);
    if (!locked) {
      return fail(errorCodes.conflict, 'A scan is already running for this contest.');
    }

    const jobId = randomUUID();
    try {
      await redisService.setnxRunResult(jobId, { userId: user.id, status: 'PENDING', result: null, createdAt: Date.now() }, JOB_TTL);
    } catch {
      await redisService.releaseLock(`plagiarism:scan:${contestId}`);
      return fail(errorCodes.internalError, 'Failed to queue the scan. Please try again.');
    }
    void runContestScan(jobId, user.id, contestId);
    return ok({ jobId, status: 'PENDING' });
  },

  async getScanJob(jobId: string, userId: string): Promise<ServiceResult<unknown>> {
    const record = await redisService.getRunResult(jobId);
    if (!record || record.userId !== userId) return fail(errorCodes.notFound, 'Scan job not found or expired.');
    if (record.status === 'PENDING') return ok({ jobId, status: 'PENDING', progress: record.progress ?? null });
    return ok(record.result);
  },

  /** Contest-wise dashboard: contests that have run submissions, each with its
   *  report counts so staff can pick one to scan / review. */
  async listContests(user: AuthorizationUser): Promise<ServiceResult<unknown>> {
    const tenantClause = isGlobalAdmin(user)
      ? ''
      : ` AND EXISTS (
          SELECT 1 FROM users creator
          WHERE creator.id = c."createdBy" AND creator."collegeId" = ?
        )`;
    const bindings: string[] = isGlobalAdmin(user) ? [] : [user.collegeId ?? ''];
    const { rows } = await db.raw(
      `SELECT c.id, c.title, c.slug, c.status, c."startTime", c."endTime",
              COALESCE(r.total, 0) AS "reportCount",
              COALESCE(r.pending, 0) AS "pendingCount",
              COALESCE(r.confirmed, 0) AS "confirmedCount",
              r."lastDetectedAt"
       FROM contests c
       LEFT JOIN (
         SELECT "contestId",
                COUNT(*) AS total,
                COUNT(*) FILTER (WHERE status = 'PENDING') AS pending,
                COUNT(*) FILTER (WHERE status = 'CONFIRMED') AS confirmed,
                MAX("detectedAt") AS "lastDetectedAt"
         FROM "plagiarismReports" GROUP BY "contestId"
       ) r ON r."contestId" = c.id
       WHERE EXISTS (SELECT 1 FROM "contestProblems" cp WHERE cp."contestId" = c.id)
       ${tenantClause}
       ORDER BY c."startTime" DESC`,
      bindings
    );
    return ok({
      contests: rows.map((c: any) => ({
        ...c,
        reportCount: Number(c.reportCount),
        pendingCount: Number(c.pendingCount),
        confirmedCount: Number(c.confirmedCount),
      })),
    });
  },

  /** Reports for one contest (list view). */
  async listReports(
    contestId: string,
    query: Record<string, string>,
    user: AuthorizationUser
  ): Promise<ServiceResult<unknown>> {
    if (!(await canAccessContest(user, contestId))) return fail(errorCodes.forbidden, 'You are not authorized to view these reports.');
    const clauses = [`r."contestId" = ?`];
    const bindings: any[] = [contestId];
    if (!isGlobalAdmin(user)) {
      clauses.push(`(p."collegeId" IS NULL OR p."collegeId" = ?)`);
      bindings.push(user.collegeId ?? '');
    }
    if (query.status && ['PENDING', 'CONFIRMED', 'DISMISSED'].includes(query.status)) {
      clauses.push(`r.status = ?`);
      bindings.push(query.status);
    }
    if (query.search) {
      clauses.push(`(ua.username ILIKE ? OR ub.username ILIKE ?)`);
      bindings.push(`%${query.search}%`, `%${query.search}%`);
    }
    const { rows } = await db.raw(
      `SELECT r.id, r.similarity, r."fingerprintScore", r."embeddingScore", r.status, r."detectedAt",
              r."problemId", p.title AS "problemTitle",
              r."userAId", ua.username AS "userA", r."userBId", ub.username AS "userB",
              jsonb_array_length(r."matchedLinesA") AS "matchedLines"
       FROM "plagiarismReports" r
       JOIN problems p ON p.id = r."problemId"
       JOIN users ua ON ua.id = r."userAId"
       JOIN users ub ON ub.id = r."userBId"
       WHERE ${clauses.join(' AND ')}
       ORDER BY r.similarity DESC, r."detectedAt" DESC`,
      bindings
    );
    return ok({ reports: rows });
  },

  /** Full report incl. both submissions' code + matched line arrays. */
  async getReport(id: string, user: AuthorizationUser): Promise<ServiceResult<unknown>> {
    if (!(await canAccessReport(user, id))) return fail(errorCodes.forbidden, 'You are not authorized to view this report.');
    const { rows } = await db.raw(
      `SELECT r.*, p.title AS "problemTitle", p.slug AS "problemSlug",
              ua.username AS "userA", ub.username AS "userB",
              sa.code AS "codeA", sa.language AS "languageA",
              sb.code AS "codeB", sb.language AS "languageB"
       FROM "plagiarismReports" r
       JOIN problems p ON p.id = r."problemId"
       JOIN users ua ON ua.id = r."userAId"
       JOIN users ub ON ub.id = r."userBId"
       JOIN submissions sa ON sa.id = r."submissionAId"
       JOIN submissions sb ON sb.id = r."submissionBId"
       WHERE r.id = ?`,
      [id]
    );
    if (rows.length === 0) return fail(errorCodes.notFound, 'Report not found.');
    return ok(rows[0]);
  },

  async resolveReport(
    id: string,
    status: string,
    reviewer: AuthorizationUser
  ): Promise<ServiceResult<unknown>> {
    if (!['CONFIRMED', 'DISMISSED', 'PENDING'].includes(status)) {
      return fail(errorCodes.validationError, 'Status must be CONFIRMED, DISMISSED or PENDING.');
    }
    if (!(await canAccessReport(reviewer, id))) return fail(errorCodes.forbidden, 'You are not authorized to update this report.');
    const { rows } = await db.raw(
      `UPDATE "plagiarismReports"
       SET status = ?, "reviewedBy" = ?, "reviewedAt" = NOW()
       WHERE id = ? RETURNING id, status`,
      [status, reviewer.id, id]
    );
    if (rows.length === 0) return fail(errorCodes.notFound, 'Report not found.');
    return ok(rows[0]);
  },
};
