import crypto from 'node:crypto';
import db from '../../config/db';
import { env } from '../../config/env';

export class TokenBudgetExceededError extends Error {
  constructor(message = 'AI token budget exhausted') {
    super(message);
    this.name = 'TokenBudgetExceededError';
  }
}

export interface ChatSessionRecord {
  id: string;
  attemptId: string | null;
  contestId: string | null;
  problemId: string;
  userId: string;
  tokensUsed: number;
  tokensReserved: number;
  tokenBudget: number;
  budgetEnforced: boolean;
  activeProvider: string | null;
  activeModel: string | null;
  configVersion: string | null;
  remainingTokens: number | null;
  availableTokens: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AISessionProviderPin {
  provider: string;
  model: string;
  configVersion: string;
}

export interface ChatMessageRecord {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  model: string | null;
  tokensUsed: number;
  createdAt: Date;
}

export interface TokenReservationRecord {
  id: string;
  sessionId: string;
  requestId: string;
  reservedTokens: number;
  settledTokens: number;
  status: 'RESERVED' | 'SETTLED' | 'RELEASED';
  provider: string | null;
  model: string | null;
  configVersion: string;
}

function toSession(row: any): ChatSessionRecord {
  const tokensUsed = Number(row.tokensUsed || 0);
  const tokensReserved = Number(row.tokensReserved || 0);
  const tokenBudget = Number(row.tokenBudget || 0);
  const budgetEnforced = row.budgetEnforced == null
    ? true
    : row.budgetEnforced === true || row.budgetEnforced === 1 || row.budgetEnforced === 'true';
  const rawActiveModel = String(row.activeModel || '').trim();
  const legacySeparator = !row.activeProvider ? rawActiveModel.indexOf('/') : -1;
  const activeProvider = row.activeProvider
    ? String(row.activeProvider)
    : legacySeparator > 0
      ? rawActiveModel.slice(0, legacySeparator)
      : null;
  const activeModel = legacySeparator > 0 ? rawActiveModel.slice(legacySeparator + 1) : (row.activeModel || null);
  return {
    ...row,
    tokensUsed,
    tokensReserved,
    tokenBudget,
    budgetEnforced,
    activeProvider,
    activeModel,
    configVersion: row.configVersion || null,
    remainingTokens: budgetEnforced ? Math.max(0, tokenBudget - tokensUsed) : null,
    availableTokens: budgetEnforced ? Math.max(0, tokenBudget - tokensUsed - tokensReserved) : null,
  };
}

function makeSessionKey(userId: string, problemId: string, contestId: string | null, attemptId: string | null): string {
  return `ai-session:${userId}:${problemId}:${contestId || 'practice'}:${attemptId || 'none'}`;
}

export class TokenAccountingService {
  /** Retrieves or initializes a session with optional hard budget enforcement. */
  async getOrCreateSession(params: {
    userId: string;
    problemId: string;
    contestId?: string | null;
    attemptId?: string | null;
    budgetOverride?: number | null;
    enforceBudget?: boolean;
    providerPin?: AISessionProviderPin;
  }): Promise<ChatSessionRecord> {
    const { userId, problemId, contestId = null, attemptId = null } = params;
    const findQuery = `SELECT * FROM ai_chat_sessions
      WHERE "userId" = ? AND "problemId" = ?
        AND "contestId" IS NOT DISTINCT FROM CAST(? AS uuid)
        AND "attemptId" IS NOT DISTINCT FROM CAST(? AS uuid)
      ORDER BY "createdAt" ASC LIMIT 1`;

    const existing = await db.raw(findQuery, [userId, problemId, contestId, attemptId]);
    if (existing.rows.length > 0) {
      const session = toSession(existing.rows[0]);
      if (params.enforceBudget != null && session.budgetEnforced !== params.enforceBudget) {
        const { rows: updated } = await db.raw(
          `UPDATE ai_chat_sessions SET "budgetEnforced" = ?, "updatedAt" = NOW()
           WHERE id = ? AND "userId" = ? RETURNING *`,
          [params.enforceBudget, session.id, userId],
        );
        return updated.length > 0 ? this.ensureProviderPin(toSession(updated[0]), params.providerPin) : session;
      }
      return this.ensureProviderPin(session, params.providerPin);
    }

    let budget = params.budgetOverride;
    if (budget == null) {
      const { rows: problems } = await db.raw(`SELECT "aiTokenBudget" FROM problems WHERE id = ?`, [problemId]);
      if (problems.length > 0 && problems[0].aiTokenBudget != null) budget = Number(problems[0].aiTokenBudget);
    }
    if (budget == null || budget <= 0) budget = env.aiDefaultTokenBudget;
    budget = Math.max(1, Math.floor(budget));

    return db.transaction(async (trx) => {
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [makeSessionKey(userId, problemId, contestId, attemptId)]);
      const { rows: again } = await trx.raw(findQuery, [userId, problemId, contestId, attemptId]);
      if (again.length > 0) {
        const session = toSession(again[0]);
        if (params.enforceBudget != null && session.budgetEnforced !== params.enforceBudget) {
          const { rows: updated } = await trx.raw(
            `UPDATE ai_chat_sessions SET "budgetEnforced" = ?, "updatedAt" = NOW()
             WHERE id = ? AND "userId" = ? RETURNING *`,
            [params.enforceBudget, session.id, userId],
          );
          return updated.length > 0
            ? this.ensureProviderPinWithExecutor(trx, toSession(updated[0]), params.providerPin)
            : session;
        }
        return this.ensureProviderPinWithExecutor(trx, session, params.providerPin);
      }

      const { rows: inserted } = await trx.raw(
        `INSERT INTO ai_chat_sessions
           ("userId", "problemId", "contestId", "attemptId", "tokensUsed", "tokensReserved", "tokenBudget", "budgetEnforced", "budgetVersion", "activeProvider", "activeModel", "configVersion", "createdAt", "updatedAt")
         VALUES (?, ?, ?, ?, 0, 0, ?, ?, 'v1', ?, ?, ?, NOW(), NOW())
         RETURNING *`,
        [
          userId,
          problemId,
          contestId,
          attemptId,
          budget,
          params.enforceBudget ?? true,
          params.providerPin?.provider ?? null,
          params.providerPin?.model ?? null,
          params.providerPin?.configVersion ?? null,
        ],
      );
      return toSession(inserted[0]);
    });
  }

  private async ensureProviderPin(session: ChatSessionRecord, pin?: AISessionProviderPin): Promise<ChatSessionRecord> {
    if (!pin || (session.activeProvider && session.activeModel && session.configVersion)) return session;
    return db.transaction((trx) => this.ensureProviderPinWithExecutor(trx, session, pin));
  }

  private async ensureProviderPinWithExecutor(
    executor: { raw: (query: string, bindings?: any[]) => Promise<{ rows: any[] }> },
    session: ChatSessionRecord,
    pin?: AISessionProviderPin,
  ): Promise<ChatSessionRecord> {
    if (!pin || (session.activeProvider && session.activeModel && session.configVersion)) return session;
    const activeProvider = session.activeProvider || pin.provider;
    const activeModel = session.activeModel || pin.model;
    const configVersion = session.configVersion || pin.configVersion;
    const { rows } = await executor.raw(
      `UPDATE ai_chat_sessions
       SET "activeProvider" = COALESCE("activeProvider", ?),
           "activeModel" = ?,
           "configVersion" = COALESCE("configVersion", ?),
           "updatedAt" = NOW()
       WHERE id = ? AND "userId" = ?
       RETURNING *`,
      [activeProvider, activeModel, configVersion, session.id, session.userId],
    );
    return rows.length > 0 ? toSession(rows[0]) : session;
  }

  /** Reserves a complete worst-case turn (prompt estimate + max output). */
  async reserveTokens(params: {
    sessionId: string;
    userId: string;
    requestId?: string;
    amount: number;
    provider?: string | null;
    model?: string | null;
    configVersion?: string;
  }): Promise<TokenReservationRecord> {
    const requestId = params.requestId || crypto.randomUUID();
    const amount = Math.max(1, Math.ceil(params.amount));
    return db.transaction(async (trx) => {
      const { rows: existing } = await trx.raw(
        `SELECT * FROM ai_token_reservations WHERE "sessionId" = ? AND "requestId" = ? FOR UPDATE`,
        [params.sessionId, requestId],
      );
      if (existing.length > 0) {
        const reservation = existing[0];
        if (reservation.status === 'RESERVED') return reservation as TokenReservationRecord;
        throw new TokenBudgetExceededError('This AI request has already been settled');
      }

      const { rows: updated } = await trx.raw(
        `UPDATE ai_chat_sessions
         SET "tokensReserved" = "tokensReserved" + ?, "updatedAt" = NOW()
         WHERE id = ? AND "userId" = ?
           AND (NOT "budgetEnforced" OR "tokensUsed" + "tokensReserved" + ? <= "tokenBudget")
         RETURNING "tokensUsed", "tokensReserved", "tokenBudget"`,
        [amount, params.sessionId, params.userId, amount],
      );
      if (updated.length === 0) {
        throw new TokenBudgetExceededError('AI token budget exhausted, including in-flight requests');
      }

      try {
        const { rows } = await trx.raw(
          `INSERT INTO ai_token_reservations
             ("sessionId", "userId", "requestId", "reservedTokens", "provider", "model", "configVersion")
           VALUES (?, ?, ?, ?, ?, ?, ?)
           RETURNING *`,
          [
            params.sessionId,
            params.userId,
            requestId,
            amount,
            params.provider ?? null,
            params.model ?? null,
            params.configVersion || 'ai-v1',
          ],
        );
        return rows[0] as TokenReservationRecord;
      } catch (err) {
        await trx.raw(
          `UPDATE ai_chat_sessions SET "tokensReserved" = GREATEST(0, "tokensReserved" - ?), "updatedAt" = NOW() WHERE id = ?`,
          [amount, params.sessionId],
        );
        throw err;
      }
    });
  }

  /** Settles a reservation with actual usage and refunds the unused portion. */
  async settleTokens(params: { reservationId: string; actualTokens: number; model?: string | null }): Promise<number> {
    const actual = Math.max(0, Math.ceil(params.actualTokens));
    return db.transaction(async (trx) => {
      const { rows: reservations } = await trx.raw(
        `SELECT * FROM ai_token_reservations WHERE id = ? FOR UPDATE`,
        [params.reservationId],
      );
      if (reservations.length === 0) throw new Error('AI token reservation not found');
      const reservation = reservations[0];
      if (reservation.status === 'SETTLED') return Number(reservation.settledTokens || 0);
      if (reservation.status === 'RELEASED') throw new Error('AI token reservation was released');
      if (actual > Number(reservation.reservedTokens)) {
        throw new TokenBudgetExceededError('AI provider usage exceeded the reserved token budget');
      }

      await trx.raw(
        `UPDATE ai_token_reservations
         SET status = 'SETTLED', "settledTokens" = ?, "settledAt" = NOW(), model = COALESCE(?, model)
         WHERE id = ?`,
        [actual, params.model ?? null, params.reservationId],
      );
      const { rows: sessions } = await trx.raw(
        `UPDATE ai_chat_sessions
         SET "tokensReserved" = GREATEST(0, "tokensReserved" - ?),
             "tokensUsed" = "tokensUsed" + ?,
             "activeModel" = COALESCE(?, "activeModel"),
             "updatedAt" = NOW()
         WHERE id = ?
         RETURNING "tokensUsed"`,
        [Number(reservation.reservedTokens), actual, params.model ?? null, reservation.sessionId],
      );
      if (sessions.length === 0) throw new Error('AI chat session not found');
      return Number(sessions[0].tokensUsed);
    });
  }

  /** Refunds a reservation when a provider call fails or the client disconnects. */
  async releaseTokens(reservationId: string): Promise<void> {
    await db.transaction(async (trx) => {
      const { rows } = await trx.raw(`SELECT * FROM ai_token_reservations WHERE id = ? FOR UPDATE`, [reservationId]);
      if (rows.length === 0 || rows[0].status !== 'RESERVED') return;
      await trx.raw(`UPDATE ai_token_reservations SET status = 'RELEASED', "settledAt" = NOW() WHERE id = ?`, [reservationId]);
      await trx.raw(
        `UPDATE ai_chat_sessions SET "tokensReserved" = GREATEST(0, "tokensReserved" - ?), "updatedAt" = NOW() WHERE id = ?`,
        [Number(rows[0].reservedTokens), rows[0].sessionId],
      );
    });
  }

  /** Backwards-compatible guarded debit for non-streaming callers. */
  async recordUsage(sessionId: string, tokens: number, model?: string): Promise<number> {
    if (tokens <= 0) return 0;
    return db.transaction(async (trx) => {
      const { rows } = await trx.raw(
        `UPDATE ai_chat_sessions
         SET "tokensUsed" = "tokensUsed" + ?, "activeModel" = COALESCE(?, "activeModel"), "updatedAt" = NOW()
         WHERE id = ? AND (NOT "budgetEnforced" OR "tokensUsed" + "tokensReserved" + ? <= "tokenBudget")
         RETURNING "tokensUsed"`,
        [tokens, model ?? null, sessionId, tokens],
      );
      if (rows.length === 0) throw new TokenBudgetExceededError();
      return Number(rows[0].tokensUsed);
    });
  }

  async getSession(sessionId: string, userId: string): Promise<ChatSessionRecord | null> {
    const { rows } = await db.raw(`SELECT * FROM ai_chat_sessions WHERE id = ? AND "userId" = ? LIMIT 1`, [sessionId, userId]);
    return rows.length > 0 ? toSession(rows[0]) : null;
  }

  async appendMessage(params: {
    sessionId: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    model?: string;
    tokensUsed: number;
  }): Promise<ChatMessageRecord> {
    const { rows } = await db.raw(
      `INSERT INTO ai_chat_messages
         ("sessionId", role, content, model, "tokensUsed", "createdAt")
       VALUES (?, ?, ?, ?, ?, NOW())
       RETURNING *`,
      [params.sessionId, params.role, params.content, params.model ?? null, params.tokensUsed],
    );
    return rows[0];
  }

  async getRecentHistory(sessionId: string, limit = 10): Promise<ChatMessageRecord[]> {
    const { rows } = await db.raw(
      `SELECT * FROM (
         SELECT * FROM ai_chat_messages WHERE "sessionId" = ? ORDER BY "createdAt" DESC LIMIT ?
       ) recent ORDER BY "createdAt" ASC`,
      [sessionId, Math.max(1, Math.min(limit, 200))],
    );
    return rows;
  }

  async clearHistory(sessionId: string): Promise<void> {
    await db.raw(`DELETE FROM ai_chat_messages WHERE "sessionId" = ?`, [sessionId]);
  }
}

export const tokenAccountingService = new TokenAccountingService();
