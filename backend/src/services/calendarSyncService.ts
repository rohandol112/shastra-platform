import { google } from 'googleapis';
import { env } from '../config/env';
import { zonedTimeToUtc } from '../utils/timezone';
import { logger } from '../utils/logger';

// Default event duration when the email doesn't specify one.
const DEFAULT_DURATION_MINUTES = 60;

// Custom reminders — the user's exact requirement: 3h, 2h, 1h, 10min before.
const REMINDER_OVERRIDES = [
  { method: 'popup' as const, minutes: 180 },
  { method: 'popup' as const, minutes: 120 },
  { method: 'popup' as const, minutes: 60 },
  { method: 'popup' as const, minutes: 10 },
];

export interface CalendarEventInput {
  summary: string;
  company: string | null;
  eventType: string | null;
  startDateTime: string;            // ISO 8601
  endDateTime: string | null;       // ISO 8601 or null
  durationMinutes: number | null;
  location: string | null;
  meetingLink: string | null;
  description: string | null;
  sourceEmailMessageId: string;     // for dedup via extendedProperties
}

export interface ActionReminderInput {
  company: string | null;
  eventType: string | null;
  /** When to begin nagging. Defaults to now. */
  startFrom: string | null;
  /** When the booking window closes; caps the repeat series. */
  deadline: string | null;
  /** Where the user goes to book. */
  actionUrl: string | null;
  sourceEmailMessageId: string;
}

/** RRULE UNTIL requires basic-format UTC: 20260730T183000Z */
function toRruleUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Google rejects an event outright once it carries a 6th reminder. */
const MAX_REMINDER_OVERRIDES = 5;
/** Calendar's per-reminder ceiling: 4 weeks, in minutes. */
const MAX_REMINDER_MINUTES = 40320;

/**
 * The next occurrence of `hour` (wall-clock, in `timeZone`) that is still in the
 * future. Anchoring in the user's own timezone matters: a 20:00 anchor computed
 * in UTC lands at 01:30 for an IST user, so every "daily" nudge would fire in
 * the middle of the night.
 */
function nextAnchor(nowMs: number, hour: number, timeZone: string): Date {
  const now = new Date(nowMs);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');

  let candidate = zonedTimeToUtc(get('year'), get('month'), get('day'), hour, 0, timeZone);
  if (candidate.getTime() <= nowMs) {
    candidate = new Date(candidate.getTime() + 24 * 3600_000);
  }
  return candidate;
}

function buildEndDateTime(start: string, end: string | null, durationMinutes: number | null): string {
  if (end) return end;
  const minutes = durationMinutes ?? DEFAULT_DURATION_MINUTES;
  return new Date(new Date(start).getTime() + minutes * 60_000).toISOString();
}

function createAuth(accessToken: string) {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  return auth;
}

export const calendarSyncService = {
  /**
   * Create a Google Calendar event with 4 custom reminders and return
   * the Calendar API event ID.
   */
  async createEvent(accessToken: string, input: CalendarEventInput): Promise<string> {
    const auth = createAuth(accessToken);
    const calendar = google.calendar({ version: 'v3', auth });

    const endDateTime = buildEndDateTime(input.startDateTime, input.endDateTime, input.durationMinutes);

    const descriptionParts = [
      input.company ? `Company: ${input.company}` : null,
      input.eventType ? `Type: ${input.eventType}` : null,
      input.meetingLink ? `Meeting link: ${input.meetingLink}` : null,
      input.description,
      '',
      '— Auto-scheduled from Gmail by Interview Sync',
    ].filter(Boolean);

    const res = await calendar.events.insert({
      calendarId: 'primary',
      requestBody: {
        summary: input.summary,
        // Both values are always normalised to UTC ISO-8601 upstream. Sending
        // timeZone explicitly stops Calendar from reinterpreting an offset-less
        // string in the calendar's own zone and shifting the event by hours.
        start: { dateTime: input.startDateTime, timeZone: 'UTC' },
        end: { dateTime: endDateTime, timeZone: 'UTC' },
        location: input.location || input.meetingLink || undefined,
        description: descriptionParts.join('\n'),
        reminders: {
          useDefault: false,
          overrides: REMINDER_OVERRIDES,
        },
        extendedProperties: {
          private: {
            sourceEmailId: input.sourceEmailMessageId,
            source: 'coding-platform-gmail-sync',
          },
        },
      },
    });

    return res.data.id!;
  },

  /**
   * Create a recurring "you still need to book your slot" reminder.
   *
   * Some invitations have no time at all — "you're shortlisted, pick a slot by
   * Friday". There is nothing to put on the calendar as an appointment, and the
   * real risk is the user forgetting until the window shuts.
   *
   * Shape of the solution is dictated by two hard Google Calendar limits, both
   * confirmed against the live API:
   *   1. Sub-daily recurrence is rejected outright — FREQ=HOURLY and
   *      FREQ=MINUTELY both return "Invalid recurrence rule". DAILY is the
   *      finest granularity available.
   *   2. An event may carry at most 5 reminder overrides.
   *
   * So the nagging is built the other way round: ONE daily event anchored near
   * the end of the day, carrying 5 popups spaced `intervalHours` apart *before*
   * it. With the 2h default that fires at 12:00, 14:00, 16:00, 18:00 and 20:00 —
   * every two hours through the day, every day, until the deadline.
   */
  async createActionReminderEvent(accessToken: string, input: ActionReminderInput): Promise<string> {
    const auth = createAuth(accessToken);
    const calendar = google.calendar({ version: 'v3', auth });

    const intervalHours = env.actionReminderIntervalHours;
    const now = Date.now();

    // Reminders count backwards from the anchor, so the anchor sits at the end
    // of the nagging window rather than the start.
    const anchor = nextAnchor(now, env.actionReminderAnchorHour, env.eventTimeZone);

    const maxSpanMs = env.actionReminderMaxDays * 24 * 3600_000;
    const requestedEnd = input.deadline ? new Date(input.deadline).getTime() : now + maxSpanMs;
    const until = new Date(Math.min(requestedEnd, now + maxSpanMs));

    // A deadline already behind us leaves nothing to remind about.
    if (until.getTime() <= now) {
      throw new Error('Action deadline has already passed; no reminder created.');
    }

    // Start must precede UNTIL or the rule is empty. When the deadline lands
    // before today's anchor, fall back to a single nudge shortly from now.
    const recurs = anchor.getTime() < until.getTime();
    const start = recurs ? anchor : new Date(now + 5 * 60_000);

    // Google caps overrides at 5, and rejects the whole event on the 6th.
    const overrides = Array.from({ length: MAX_REMINDER_OVERRIDES }, (_, i) => ({
      method: 'popup' as const,
      minutes: i * intervalHours * 60,
    })).filter((o) => o.minutes <= MAX_REMINDER_MINUTES);

    const summary = input.company
      ? `Action needed: book your ${input.eventType ?? 'interview'} slot — ${input.company}`
      : `Action needed: book your ${input.eventType ?? 'interview'} slot`;

    const descriptionParts = [
      input.company ? `Company: ${input.company}` : null,
      'You have been shortlisted but have not booked a time yet.',
      input.actionUrl ? `Book here: ${input.actionUrl}` : null,
      input.deadline ? `Deadline: ${new Date(input.deadline).toISOString()}` : null,
      '',
      `Reminds you every ${intervalHours}h until you book. Delete this event once done.`,
      '— Auto-scheduled from Gmail by Interview Sync',
    ].filter(Boolean);

    const res = await calendar.events.insert({
      calendarId: 'primary',
      requestBody: {
        summary,
        start: { dateTime: start.toISOString(), timeZone: 'UTC' },
        end: { dateTime: new Date(start.getTime() + 15 * 60_000).toISOString(), timeZone: 'UTC' },
        description: descriptionParts.join('\n'),
        // UNTIL must be a UTC basic-format timestamp, and RFC 5545 forbids
        // pairing it with COUNT — the span is capped above instead.
        ...(recurs ? { recurrence: [`RRULE:FREQ=DAILY;UNTIL=${toRruleUtc(until)}`] } : {}),
        reminders: {
          useDefault: false,
          overrides,
        },
        extendedProperties: {
          private: {
            sourceEmailId: input.sourceEmailMessageId,
            source: 'coding-platform-gmail-sync',
            kind: 'action_required',
          },
        },
      },
    });

    return res.data.id!;
  },

  /**
   * Check if we've already created a calendar event for a given email message ID.
   * Uses extendedProperties search to avoid duplicates.
   */
  async findExistingEvent(accessToken: string, emailMessageId: string): Promise<string | null> {
    const auth = createAuth(accessToken);
    const calendar = google.calendar({ version: 'v3', auth });

    try {
      const res = await calendar.events.list({
        calendarId: 'primary',
        privateExtendedProperty: [`sourceEmailId=${emailMessageId}`],
        maxResults: 1,
      });

      const items = res.data.items ?? [];
      return items.length > 0 ? items[0].id! : null;
    } catch (err) {
      logger.warn({ err, emailMessageId }, 'Failed to search for existing calendar event');
      return null;
    }
  },

  /**
   * Delete a synced calendar event (e.g. if the user removes it from the dashboard).
   */
  async deleteEvent(accessToken: string, googleEventId: string): Promise<void> {
    const auth = createAuth(accessToken);
    const calendar = google.calendar({ version: 'v3', auth });

    await calendar.events.delete({
      calendarId: 'primary',
      eventId: googleEventId,
    });
  },
};
