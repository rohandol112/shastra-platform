import db from '../config/db';
import { v4 as uuidv4 } from 'uuid';

export interface ScannedEmailRow {
  id: string;
  userId: string;
  /** Google subject id (`sub`) of the mailbox this message came from. */
  googleUserId: string | null;
  /** Address of that mailbox, for display. */
  googleEmail: string | null;
  messageId: string;
  threadId: string | null;
  subject: string | null;
  fromEmail: string | null;
  receivedAt: Date | null;
  snippet: string | null;
  bodyText: string | null;
  isRelevant: boolean | null;
  parsed: boolean;
  eventData: Record<string, unknown> | null;
  groqTokensUsed: number;
  /** Failed AI-extraction attempts. Retried until MAX_PARSE_ATTEMPTS. */
  parseAttempts: number;
  parseError: string | null;
  createdAt: Date;
}

/** Give up on an email after this many failed extraction attempts. */
export const MAX_PARSE_ATTEMPTS = 3;

export interface InsertEmailData {
  userId: string;
  googleUserId?: string | null;
  googleEmail?: string | null;
  messageId: string;
  threadId?: string | null;
  subject?: string | null;
  fromEmail?: string | null;
  receivedAt?: Date | null;
  snippet?: string | null;
  bodyText?: string | null;
}

export class EmailRepository {
  /** Check if an email is already stored for this user. */
  async existsByUserAndMessageId(userId: string, messageId: string): Promise<boolean> {
    const { rows } = await db.raw(
      `SELECT 1 FROM scanned_emails WHERE "userId" = ? AND "messageId" = ? LIMIT 1`,
      [userId, messageId]
    );
    return rows.length > 0;
  }

  /**
   * Batch-insert scanned emails. Every message handed to this method is stored —
   * relevance is decided later by the pre-filter, so this table stays a complete
   * record of what was scanned rather than only what matched.
   *
   * Duplicates are skipped via ON CONFLICT. On a repeat scan the conflicting row
   * has its Google provenance backfilled, so rows written before those columns
   * existed pick them up instead of staying null forever.
   */
  async insertBatch(emails: InsertEmailData[]): Promise<number> {
    if (emails.length === 0) return 0;

    const values: unknown[] = [];
    const placeholders: string[] = [];

    for (const e of emails) {
      const id = uuidv4();
      placeholders.push('(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      values.push(
        id,
        e.userId,
        e.googleUserId ?? null,
        e.googleEmail ?? null,
        e.messageId,
        e.threadId ?? null,
        e.subject ?? null,
        e.fromEmail ?? null,
        e.receivedAt ?? null,
        e.snippet ?? null,
        e.bodyText ?? null,
      );
    }

    // DO UPDATE makes rowCount include backfilled duplicates, which would report
    // every re-scanned email as newly stored. `xmax = 0` is true only for rows
    // this statement actually inserted, so count those instead.
    const { rows } = await db.raw(
      `INSERT INTO scanned_emails (id, "userId", "googleUserId", "googleEmail", "messageId", "threadId", subject, "fromEmail", "receivedAt", snippet, "bodyText")
       VALUES ${placeholders.join(', ')}
       ON CONFLICT ("userId", "messageId") DO UPDATE SET
         "googleUserId" = COALESCE(scanned_emails."googleUserId", EXCLUDED."googleUserId"),
         "googleEmail"  = COALESCE(scanned_emails."googleEmail", EXCLUDED."googleEmail")
       RETURNING (xmax = 0) AS inserted`,
      values as any[]
    );
    return (rows as { inserted: boolean }[]).filter((r) => r.inserted).length;
  }

  /** Emails where pre-filter hasn't run yet. */
  async findUnprocessed(userId: string, limit = 200): Promise<ScannedEmailRow[]> {
    const { rows } = await db.raw(
      `SELECT * FROM scanned_emails
       WHERE "userId" = ? AND "isRelevant" IS NULL
       ORDER BY "receivedAt" DESC NULLS LAST, "createdAt" DESC, id
       LIMIT ?`,
      [userId, limit]
    );
    return rows;
  }

  /**
   * Emails that passed pre-filter but haven't been sent to Groq yet.
   * Bounded: every row here costs a paid LLM call, so one sync must never be
   * able to fan out over an entire backlog.
   */
  async findRelevantUnparsed(userId: string, limit = 25): Promise<ScannedEmailRow[]> {
    // Newest first: an interview invite that arrived an hour ago is the one whose
    // event is most likely still ahead of us. When the limit truncates a backlog,
    // the emails left for the next sync are the stalest ones, not the freshest.
    // The secondary keys make the order total, so a tie in receivedAt can't
    // shuffle rows between runs and starve one of them.
    const { rows } = await db.raw(
      `SELECT * FROM scanned_emails
       WHERE "userId" = ? AND "isRelevant" = true AND parsed = false
         AND "parseAttempts" < ?
       ORDER BY "receivedAt" DESC NULLS LAST, "createdAt" DESC, id
       LIMIT ?`,
      [userId, MAX_PARSE_ATTEMPTS, limit]
    );
    return rows;
  }

  /**
   * Record a failed extraction attempt without closing the email out.
   *
   * The row stays `parsed = false`, so the next sync picks it up again — until
   * MAX_PARSE_ATTEMPTS, at which point findRelevantUnparsed stops selecting it
   * and the stored parseError explains why.
   */
  async markParseFailure(id: string, error: string): Promise<void> {
    await db.raw(
      `UPDATE scanned_emails
       SET "parseAttempts" = "parseAttempts" + 1, "parseError" = ?
       WHERE id = ?`,
      [error.slice(0, 500), id]
    );
  }

  /** Clear the failure state so an email is retried from scratch. */
  async resetParseState(userId: string): Promise<number> {
    const { rowCount } = await db.raw(
      `UPDATE scanned_emails
       SET parsed = false, "parseAttempts" = 0, "parseError" = NULL
       WHERE "userId" = ? AND "eventData" IS NULL AND ("parseAttempts" > 0 OR parsed = true)`,
      [userId]
    );
    return rowCount ?? 0;
  }

  async markRelevance(id: string, isRelevant: boolean): Promise<void> {
    await db.raw(
      `UPDATE scanned_emails SET "isRelevant" = ? WHERE id = ?`,
      [isRelevant, id]
    );
  }

  async markParsed(id: string, eventData: Record<string, unknown> | null, tokensUsed: number): Promise<void> {
    // JSON.stringify(null) is the string 'null', which lands in jsonb as a JSON
    // null literal rather than SQL NULL — so `"eventData" IS NULL` never matched.
    await db.raw(
      `UPDATE scanned_emails SET parsed = true, "eventData" = ?::jsonb, "groqTokensUsed" = ? WHERE id = ?`,
      [eventData === null ? null : JSON.stringify(eventData), tokensUsed, id]
    );
  }

  /** Paginated list of emails for a user, with optional filters. */
  async findByUser(
    userId: string,
    opts: { page?: number; limit?: number; isRelevant?: boolean | null; parsed?: boolean }
  ): Promise<{ emails: ScannedEmailRow[]; total: number }> {
    const page = opts.page ?? 1;
    const limit = opts.limit ?? 20;
    const offset = (page - 1) * limit;

    const clauses: string[] = ['"userId" = ?'];
    const bindings: unknown[] = [userId];

    if (opts.isRelevant !== undefined && opts.isRelevant !== null) {
      clauses.push('"isRelevant" = ?');
      bindings.push(opts.isRelevant);
    }
    if (opts.parsed !== undefined) {
      clauses.push('parsed = ?');
      bindings.push(opts.parsed);
    }

    const where = clauses.join(' AND ');

    const { rows: emails } = await db.raw(
      `SELECT * FROM scanned_emails WHERE ${where} ORDER BY "receivedAt" DESC LIMIT ? OFFSET ?`,
      [...bindings, limit, offset] as any[]
    );

    const { rows: countResult } = await db.raw(
      `SELECT COUNT(id)::int AS total FROM scanned_emails WHERE ${where}`,
      bindings as any[]
    );

    return { emails, total: countResult[0]?.total ?? 0 };
  }

  /** Aggregate stats for a user. */
  async getStats(userId: string): Promise<{
    totalEmails: number;
    relevantEmails: number;
    parsedEmails: number;
    totalTokensUsed: number;
  }> {
    const { rows } = await db.raw(
      `SELECT
         COUNT(id)::int AS "totalEmails",
         COUNT(id) FILTER (WHERE "isRelevant" = true)::int AS "relevantEmails",
         COUNT(id) FILTER (WHERE parsed = true)::int AS "parsedEmails",
         COALESCE(SUM("groqTokensUsed"), 0)::int AS "totalTokensUsed"
       FROM scanned_emails
       WHERE "userId" = ?`,
      [userId]
    );
    return rows[0];
  }
}

export default new EmailRepository();
