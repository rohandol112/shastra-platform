import { googleOAuthService, GoogleReauthRequiredError } from './googleOAuthService';
import { gmailService } from './gmailService';
import { emailPreFilter } from './emailPreFilter';
import { groqParserService, type GroqParsedEvent } from './groqParserService';
import { calendarSyncService } from './calendarSyncService';
import { fastEventParser, type FastParsedEvent } from './fastEventParser';
import { parseDateTimeInZone } from '../utils/timezone';
import emailRepository from '../repositories/emailRepository';
import calendarEventRepository from '../repositories/calendarEventRepository';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { ok, fail, type ServiceResult } from '../types/serviceResult';
import { errorCodes, errorMessages } from '../constants/messages';
import googleTokenRepository from '../repositories/googleTokenRepository';

export interface SyncResult {
  fetched: number;
  newStored: number;
  relevant: number;
  parsed: number;
  /** Resolved by the deterministic parser — no LLM tokens spent. */
  fastParsed: number;
  /** Needed the LLM fallback. */
  groqParsed: number;
  eventsCreated: number;
  eventsSynced: number;
  errors: string[];
}

/** Adapt the deterministic parser's output to the shared event shape. */
function fastToGroqShape(fast: FastParsedEvent): GroqParsedEvent {
  return {
    kind: fast.kind,
    company: fast.company,
    eventType: fast.eventType,
    startDateTime: fast.startDateTime,
    endDateTime: fast.endDateTime,
    durationMinutes: fast.durationMinutes,
    location: fast.location,
    meetingLink: fast.meetingLink,
    deadline: fast.deadline,
    actionUrl: fast.actionUrl,
    interviewerName: null,
    additionalNotes: fast.additionalNotes,
    confidence: fast.confidence,
  };
}

/**
 * Main pipeline: Fetch → Store → Pre-filter → Groq Parse → Calendar Sync.
 * Called by both the manual sync endpoint and the background cron.
 */
export const gmailSyncOrchestrator = {
  /**
   * @param opts.force skip the manual-sync throttle (used by the background
   *        cron, whose own cadence is the rate limit).
   */
  async syncForUser(userId: string, opts: { force?: boolean } = {}): Promise<ServiceResult<SyncResult>> {
    const stats: SyncResult = {
      fetched: 0,
      newStored: 0,
      relevant: 0,
      parsed: 0,
      fastParsed: 0,
      groqParsed: 0,
      eventsCreated: 0,
      eventsSynced: 0,
      errors: [],
    };

    // ── 0. Verify the user has connected Gmail ──────────────────────
    const tokenRow = await googleTokenRepository.findByUserId(userId);
    if (!tokenRow) {
      return fail(errorCodes.gmailNotConnected, errorMessages[errorCodes.gmailNotConnected]);
    }

    // ── 0b. Throttle manual syncs ───────────────────────────────────
    // POST /sync was unbounded: a client in a loop could burn the whole Gmail
    // quota and Groq budget in minutes. Enforced against a stored timestamp
    // rather than in-memory state so it still holds with multiple replicas.
    if (!opts.force && env.syncMinIntervalSeconds > 0) {
      const since = await googleTokenRepository.secondsSinceLastSync(userId);
      if (since !== null && since < env.syncMinIntervalSeconds) {
        return fail(
          errorCodes.rateLimitExceeded,
          `Sync was run ${Math.floor(since)}s ago. Try again in ${Math.ceil(env.syncMinIntervalSeconds - since)}s.`
        );
      }
    }
    await googleTokenRepository.markSyncStarted(userId);

    let accessToken: string;
    try {
      accessToken = await googleOAuthService.getAccessToken(userId);
    } catch (err) {
      // A revoked/expired grant is not an upstream outage — it's the user's
      // account needing re-consent, so surface it as GMAIL_NOT_CONNECTED (403)
      // and let the frontend show "Connect Gmail" instead of a retry button.
      if (err instanceof GoogleReauthRequiredError) {
        return fail(errorCodes.gmailNotConnected, err.message);
      }
      const msg = err instanceof Error ? err.message : String(err);
      return fail(errorCodes.gmailSyncFailed, `Failed to get Google access token: ${msg}`);
    }

    // ── 1. Fetch recent emails from Gmail API ───────────────────────
    let rawEmails;
    try {
      rawEmails = await gmailService.fetchRecentEmails(accessToken, env.gmailMaxResultsPerScan);
      stats.fetched = rawEmails.length;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return fail(errorCodes.gmailSyncFailed, `Gmail fetch failed: ${msg}`);
    }

    // ── 2. Store new emails (dedup by messageId) ────────────────────
    if (rawEmails.length > 0) {
      // Every fetched message is stored, tagged with the Google account it came
      // from — the pre-filter and AI steps below only annotate these rows.
      const insertRows = rawEmails.map((e) => ({
        userId,
        googleUserId: tokenRow.googleUserId ?? null,
        googleEmail: tokenRow.googleEmail ?? null,
        messageId: e.messageId,
        threadId: e.threadId,
        subject: e.subject,
        fromEmail: e.fromEmail,
        receivedAt: e.receivedAt,
        snippet: e.snippet,
        bodyText: e.bodyText,
      }));
      stats.newStored = await emailRepository.insertBatch(insertRows);
    }

    // ── 3. Pre-filter: run isParse heuristic on unchecked emails ────
    const unprocessed = await emailRepository.findUnprocessed(userId);
    for (const email of unprocessed) {
      const relevant = emailPreFilter.isRelevant(email.subject, email.fromEmail, email.bodyText);
      await emailRepository.markRelevance(email.id, relevant);
      if (relevant) stats.relevant++;
    }

    // ── 4. Extract event details from relevant emails ───────────────
    // The deterministic parser runs first and, when it is confident, the LLM is
    // never called for that email at all. Most recruiting mail states its date,
    // time and link in predictable shapes, so this is where the token bill drops.
    const toParse = await emailRepository.findRelevantUnparsed(userId);
    for (const email of toParse) {
      let marked = false;
      try {
        let eventData: GroqParsedEvent | null = null;
        let tokensUsed = 0;

        const fast = env.fastParserEnabled
          ? fastEventParser.parse({
              subject: email.subject,
              fromEmail: email.fromEmail,
              bodyText: email.bodyText,
              receivedAt: email.receivedAt,
            })
          : null;

        if (fast) {
          eventData = fastToGroqShape(fast);
          stats.fastParsed++;
        } else {
          const result = await groqParserService.parseEmail({
            subject: email.subject,
            fromEmail: email.fromEmail,
            bodyText: email.bodyText,
          });
          eventData = result.eventData;
          tokensUsed = result.tokensUsed;
          if (tokensUsed > 0) stats.groqParsed++;
        }

        await emailRepository.markParsed(email.id, eventData as Record<string, unknown> | null, tokensUsed);
        marked = true;

        // An action_required result has no startDateTime by definition — gating
        // solely on that (as this used to) silently dropped every "you're
        // shortlisted, pick a slot" email after paying to parse it.
        if (eventData && (eventData.startDateTime || eventData.kind === 'action_required')) {
          const created = await createCalendarEventRecord(userId, email.id, eventData);
          if (created) stats.eventsCreated++;
        }

        stats.parsed++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn({ err: msg, emailId: email.id }, 'Groq parsing failed for email');
        stats.errors.push(`Parse error (${email.subject}): ${msg}`);

        // Record the attempt rather than closing the email out. Marking it
        // `parsed` here — as this used to — made every transient fault permanent:
        // one sync run with an unset GROQ_API_KEY or a rate limit silently
        // retired the email with eventData = null and no way back.
        //
        // Only skip this when the row was already written successfully, since
        // then the failure came from the calendar-record step, not the parse.
        if (!marked) {
          await emailRepository.markParseFailure(email.id, msg);
        }
      }
    }

    // ── 5. Sync unsynced events to Google Calendar ──────────────────
    const toSync = await calendarEventRepository.findUnsyncedForUser(userId);
    for (const event of toSync) {
      try {
        // Check Calendar for existing event (dedup via extendedProperties)
        const sourceMessageId = (event as any).sourceMessageId as string | undefined;
        if (sourceMessageId) {
          const existingGoogleId = await calendarSyncService.findExistingEvent(accessToken, sourceMessageId);
          if (existingGoogleId) {
            await calendarEventRepository.markSynced(event.id, existingGoogleId);
            stats.eventsSynced++;
            continue;
          }
        }

        // An action_required row has no real appointment time — it becomes a
        // repeating nudge until the booking deadline instead of a single event.
        const googleEventId =
          event.eventKind === 'action_required'
            ? await calendarSyncService.createActionReminderEvent(accessToken, {
                company: event.company,
                eventType: event.eventType,
                startFrom: new Date(event.startTime).toISOString(),
                deadline: event.deadline ? new Date(event.deadline).toISOString() : null,
                actionUrl: event.actionUrl,
                sourceEmailMessageId: sourceMessageId ?? event.emailId,
              })
            : await calendarSyncService.createEvent(accessToken, {
                summary: event.summary,
                company: event.company,
                eventType: event.eventType,
                startDateTime: new Date(event.startTime).toISOString(),
                endDateTime: event.endTime ? new Date(event.endTime).toISOString() : null,
                durationMinutes: null,
                location: event.location,
                meetingLink: event.meetingLink,
                description: event.description,
                sourceEmailMessageId: sourceMessageId ?? event.emailId,
              });

        await calendarEventRepository.markSynced(event.id, googleEventId);
        stats.eventsSynced++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn({ err: msg, eventId: event.id }, 'Calendar sync failed for event');
        await calendarEventRepository.markSyncError(event.id, msg);
        stats.errors.push(`Sync error (${event.summary}): ${msg}`);
      }
    }

    return ok(stats);
  },
};

/**
 * Guard against the "next Tuesday" strings an LLM sometimes emits, and read
 * offset-less values in the configured timezone rather than as UTC — the model
 * is instructed to return a bare local time when the email states no zone.
 */
function toValidDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  return parseDateTimeInZone(value, env.eventTimeZone);
}

/**
 * Create a calendar_events DB row from a Groq-parsed result. The actual
 * push to Google Calendar happens in step 5 of the pipeline.
 *
 * Returns true when a row was actually created.
 */
async function createCalendarEventRecord(
  userId: string,
  emailId: string,
  data: GroqParsedEvent
): Promise<boolean> {
  // Skip if we already have an event for this email
  const existing = await calendarEventRepository.findByUserAndEmailId(userId, emailId);
  if (existing) return false;

  // ── Action required: shortlisted, but the user must pick a slot ────
  if (data.kind === 'action_required') {
    return createActionRequiredRecord(userId, emailId, data);
  }

  // An unparseable start time used to reach the INSERT as `Invalid Date`, which
  // Postgres rejects — aborting the whole email's parse step.
  const startTime = toValidDate(data.startDateTime);
  if (!startTime) {
    logger.info({ emailId, startDateTime: data.startDateTime }, 'Skipping event: unparseable start time');
    return false;
  }

  // The scan window reaches back days, so past events would be re-created on
  // the Calendar every time a mailbox is re-scanned. Nothing useful to remind
  // anyone about, either.
  if (startTime.getTime() < Date.now() - 24 * 60 * 60 * 1000) {
    logger.info({ emailId, startTime }, 'Skipping event: start time already passed');
    return false;
  }

  const parsedEnd = toValidDate(data.endDateTime);
  const durationMinutes = typeof data.durationMinutes === 'number' && data.durationMinutes > 0
    ? data.durationMinutes
    : 60;

  // Ignore an end time that lands at or before the start (LLMs do produce these).
  const endTime = parsedEnd && parsedEnd.getTime() > startTime.getTime()
    ? parsedEnd
    : new Date(startTime.getTime() + durationMinutes * 60_000);

  const summary = [data.company, data.eventType]
    .filter(Boolean)
    .join(' — ') || 'Interview/Assessment';

  await calendarEventRepository.create({
    userId,
    emailId,
    summary,
    company: data.company,
    eventType: data.eventType,
    startTime,
    endTime,
    location: data.location,
    meetingLink: data.meetingLink,
    description: data.additionalNotes,
  });

  return true;
}

/**
 * Persist a "you must book a slot" row.
 *
 * `startTime` here means "when the nagging begins", not when an interview is —
 * the column is NOT NULL and step 5 turns this into a repeating reminder rather
 * than an appointment.
 */
async function createActionRequiredRecord(
  userId: string,
  emailId: string,
  data: GroqParsedEvent
): Promise<boolean> {
  const deadline = toValidDate(data.deadline);

  // Nothing to chase once the window has shut.
  if (deadline && deadline.getTime() < Date.now()) {
    logger.info({ emailId, deadline }, 'Skipping action reminder: deadline already passed');
    return false;
  }

  // Without a stated deadline, nag for a bounded default rather than forever.
  const effectiveDeadline =
    deadline ?? new Date(Date.now() + env.actionReminderDefaultDays * 24 * 3600_000);

  const startTime = new Date(Date.now() + 60_000);

  const summary = data.company
    ? `Action needed: book your ${data.eventType ?? 'interview'} slot — ${data.company}`
    : `Action needed: book your ${data.eventType ?? 'interview'} slot`;

  await calendarEventRepository.create({
    userId,
    emailId,
    eventKind: 'action_required',
    deadline: effectiveDeadline,
    actionUrl: data.actionUrl ?? null,
    summary,
    company: data.company,
    eventType: data.eventType,
    startTime,
    // endTime is NOT NULL; the reminder instances are short by construction.
    endTime: new Date(startTime.getTime() + 15 * 60_000),
    location: data.location,
    meetingLink: data.meetingLink,
    description: data.additionalNotes,
  });

  return true;
}
