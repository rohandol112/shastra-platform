import { env } from '../config/env';
import { zonedTimeToUtc } from '../utils/timezone';

/**
 * Deterministic, zero-cost extraction of interview/assessment details.
 *
 * Runs *before* Groq. Most recruiting mail states its date, time and link in a
 * handful of predictable shapes, and matching those with regexes costs nothing —
 * every email resolved here is an LLM call not made. Groq stays as the fallback
 * for genuinely unusual prose.
 *
 * Bias: this parser only claims a result when the evidence is unambiguous. A
 * wrong calendar entry is worse than a few hundred spent tokens, so anything
 * doubtful returns null and defers to the model.
 */

export type ParsedEventKind = 'scheduled' | 'action_required';

export interface FastParsedEvent {
  kind: ParsedEventKind;
  company: string | null;
  eventType: string | null;
  /** Set for kind='scheduled'. UTC ISO-8601. */
  startDateTime: string | null;
  endDateTime: string | null;
  durationMinutes: number | null;
  location: string | null;
  meetingLink: string | null;
  /** Set for kind='action_required': when the window to act closes. UTC ISO-8601. */
  deadline: string | null;
  /** Where the user goes to act (booking/slot-selection page). */
  actionUrl: string | null;
  additionalNotes: string | null;
  confidence: number;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Phrases meaning "you must go and pick a time yourself".
 * These emails have no fixed start time, so they can never produce a normal
 * event — they previously fell straight through the pipeline and vanished.
 */
const ACTION_REQUIRED_PATTERNS: RegExp[] = [
  /\b(select|choose|pick|book|confirm|reserve)\s+(your|a|an|the)?\s*(preferred\s+)?(interview\s+)?(time\s+)?slot\b/i,
  /\bslot\s+(booking|selection)\b/i,
  /\bbook\s+(your|a|an)\s+(interview|call|meeting|assessment)\b/i,
  /\bschedule\s+(your|a|an)\s+(interview|call|meeting|assessment)\b/i,
  /\bchoose\s+(a|your)\s+(time|date)\b/i,
  /\bselect\s+(a|your)\s+(preferred\s+)?(time|date)\b/i,
  /\bconfirm\s+your\s+availability\b/i,
  /\bshare\s+your\s+availability\b/i,
  /\blet\s+us\s+know\s+your\s+availability\b/i,
  /\bpick\s+a\s+time\s+that\s+works\b/i,
  /\bself[-\s]?schedule\b/i,
];

/** Phrases introducing a cut-off, captured so the date right after them wins. */
const DEADLINE_LEAD_PATTERNS: RegExp[] = [
  /\b(?:by|before|on or before|no later than|latest by|due(?:\s+on|\s+by)?|deadline(?:\s+is|\s*:)?|last date(?:\s+is|\s*:)?|expires?(?:\s+on)?|valid till|valid until|closes on)\b/i,
];

const MEETING_LINK_RE =
  /https?:\/\/(?:[\w-]+\.)*(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|meet\.jit\.si)\/[^\s<>"')]+/i;

/** Any URL — used as the booking link for action-required mail. */
const ANY_URL_RE = /https?:\/\/[^\s<>"')]+/i;

const BOOKING_LINK_RE =
  /https?:\/\/[^\s<>"')]*(?:schedul|calendl|booking|book|slot|interview|hirevue|karat|greenhouse|lever|ashby|workday|calendar)[^\s<>"')]*/i;

const DURATION_RE = /\b(\d{1,3})\s*(?:-|–|to)?\s*(minute|min|hour|hr)s?\b/i;

interface DateMatch {
  year: number;
  month: number;
  day: number;
  index: number;
  length: number;
}

/** Numeric dates: 28-07-2026, 28/07/2026, 2026-07-28. */
function findNumericDates(text: string): DateMatch[] {
  const out: DateMatch[] = [];

  // ISO first — unambiguous.
  for (const m of text.matchAll(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/g)) {
    out.push({
      year: Number(m[1]), month: Number(m[2]), day: Number(m[3]),
      index: m.index ?? 0, length: m[0].length,
    });
  }

  for (const m of text.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/g)) {
    let a = Number(m[1]);
    let b = Number(m[2]);
    let year = Number(m[3]);
    if (year < 100) year += 2000;

    // Day/month order is genuinely ambiguous (03-04-2026). Resolve it only when
    // one component cannot be a month; otherwise honour the configured
    // convention rather than guessing per-email.
    let day: number;
    let month: number;
    if (a > 12 && b <= 12) {
      day = a; month = b;
    } else if (b > 12 && a <= 12) {
      day = b; month = a;
    } else if (a > 12 && b > 12) {
      continue; // not a date
    } else {
      if (env.dateOrderDayFirst) { day = a; month = b; } else { day = b; month = a; }
    }

    out.push({ year, month, day, index: m.index ?? 0, length: m[0].length });
  }

  return out;
}

/** Textual dates: 28 July 2026, July 28 2026, 28th Jul. */
function findTextualDates(text: string, fallbackYear: number): DateMatch[] {
  const out: DateMatch[] = [];
  const monthAlt = Object.keys(MONTHS).join('|');

  // 28 July 2026 / 28th Jul
  const dmy = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthAlt})[a-z]*\\.?(?:,?\\s+(\\d{4}))?\\b`,
    'gi'
  );
  for (const m of text.matchAll(dmy)) {
    out.push({
      year: m[3] ? Number(m[3]) : fallbackYear,
      month: MONTHS[m[2].slice(0, 3).toLowerCase()],
      day: Number(m[1]),
      index: m.index ?? 0,
      length: m[0].length,
    });
  }

  // July 28, 2026 / Jul 28
  const mdy = new RegExp(
    `\\b(${monthAlt})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`,
    'gi'
  );
  for (const m of text.matchAll(mdy)) {
    out.push({
      year: m[3] ? Number(m[3]) : fallbackYear,
      month: MONTHS[m[1].slice(0, 3).toLowerCase()],
      day: Number(m[2]),
      index: m.index ?? 0,
      length: m[0].length,
    });
  }

  return out;
}

function isValidDate(d: DateMatch): boolean {
  if (d.month < 1 || d.month > 12 || d.day < 1 || d.day > 31) return false;
  if (d.year < 2000 || d.year > 2100) return false;
  const probe = new Date(Date.UTC(d.year, d.month - 1, d.day));
  return probe.getUTCMonth() === d.month - 1 && probe.getUTCDate() === d.day;
}

function findDates(text: string, fallbackYear: number): DateMatch[] {
  return [...findNumericDates(text), ...findTextualDates(text, fallbackYear)]
    .filter(isValidDate)
    .sort((a, b) => a.index - b.index);
}

interface TimeMatch {
  hour: number;
  minute: number;
  index: number;
}

function findTimes(text: string): TimeMatch[] {
  const out: TimeMatch[] = [];

  for (const m of text.matchAll(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/gi)) {
    let hour = Number(m[1]);
    const minute = Number(m[2]);
    const mer = m[3]?.toLowerCase();
    if (hour > 23 || minute > 59) continue;
    if (mer === 'pm' && hour < 12) hour += 12;
    if (mer === 'am' && hour === 12) hour = 0;
    out.push({ hour, minute, index: m.index ?? 0 });
  }

  // Bare "6 PM" — only with a meridiem, since a naked number is not a time.
  for (const m of text.matchAll(/\b(\d{1,2})\s*(am|pm)\b/gi)) {
    let hour = Number(m[1]);
    if (hour > 12) continue;
    const mer = m[2].toLowerCase();
    if (mer === 'pm' && hour < 12) hour += 12;
    if (mer === 'am' && hour === 12) hour = 0;
    // Skip if this position was already captured by the HH:MM pass.
    if (out.some((t) => Math.abs(t.index - (m.index ?? 0)) < 3)) continue;
    out.push({ hour, minute: 0, index: m.index ?? 0 });
  }

  return out.sort((a, b) => a.index - b.index);
}

/** Company from the sender's display name, falling back to its domain. */
function inferCompany(fromEmail: string | null): string | null {
  if (!fromEmail) return null;

  const display = fromEmail.match(/^\s*"?([^"<]+?)"?\s*</);
  if (display) {
    const name = display[1].trim();
    // Generic mailbox names describe the function, not the company.
    if (name && !/^(no[-\s]?reply|do[-\s]?not[-\s]?reply|team|careers|hr|talent|recruiting|jobs|notifications?)$/i.test(name)) {
      return name;
    }
  }

  const domain = fromEmail.match(/@([\w.-]+)/)?.[1]?.toLowerCase();
  if (!domain) return null;
  if (/^(gmail|googlemail|yahoo|outlook|hotmail|icloud|proton(mail)?)\./.test(domain)) return null;

  const core = domain.replace(/\.(com|co|org|net|io|in|ai|dev)(\.[a-z]{2})?$/, '').split('.').pop();
  if (!core) return null;
  return core.charAt(0).toUpperCase() + core.slice(1);
}

function detectEventType(text: string): string | null {
  if (/\b(online assessment|coding (assessment|challenge|test)|\boa\b)/i.test(text)) return 'oa';
  if (/\bphone (screen|interview)\b/i.test(text)) return 'phone_screen';
  if (/\b(virtual onsite|onsite interview)\b/i.test(text)) return 'onsite';
  if (/\btake[-\s]?home\b/i.test(text)) return 'take_home';
  if (/\binterview\b/i.test(text)) return 'interview';
  if (/\bassessment\b/i.test(text)) return 'assessment';
  return null;
}

/** The date nearest *after* a deadline phrase, else the first date present. */
function pickDeadlineDate(text: string, dates: DateMatch[]): DateMatch | null {
  if (dates.length === 0) return null;

  for (const lead of DEADLINE_LEAD_PATTERNS) {
    const m = text.match(lead);
    if (m?.index === undefined) continue;
    const after = dates.filter((d) => d.index >= m.index!).sort((a, b) => a.index - b.index);
    if (after.length > 0) return after[0];
  }

  return dates[0];
}

export const fastEventParser = {
  /**
   * Attempt a confident, LLM-free extraction.
   * Returns null when the email needs the model's judgement.
   */
  parse(email: {
    subject: string | null;
    fromEmail: string | null;
    bodyText: string | null;
    receivedAt?: Date | null;
  }): FastParsedEvent | null {
    const subject = email.subject ?? '';
    const body = (email.bodyText ?? '').slice(0, 6000);
    const text = `${subject}\n${body}`;
    if (!text.trim()) return null;

    const tz = env.eventTimeZone;
    const received = email.receivedAt ?? new Date();
    const fallbackYear = received.getUTCFullYear();

    const dates = findDates(text, fallbackYear);
    const times = findTimes(text);
    const company = inferCompany(email.fromEmail);
    const eventType = detectEventType(text);
    const meetingLink = text.match(MEETING_LINK_RE)?.[0] ?? null;

    const isActionRequired = ACTION_REQUIRED_PATTERNS.some((re) => re.test(text));

    // ── Action-required: no fixed time, the user must go and book one ──
    // Checked BEFORE the scheduled branch: such mail often quotes a deadline
    // date, which would otherwise be mistaken for the interview time itself.
    if (isActionRequired) {
      const deadlineDate = pickDeadlineDate(text, dates);
      const deadline = deadlineDate
        ? zonedTimeToUtc(
            deadlineDate.year, deadlineDate.month, deadlineDate.day,
            // End of the stated day: a "by 30-07" cut-off means the 30th is
            // still usable, not that it expired at midnight as it began.
            23, 59, tz
          ).toISOString()
        : null;

      const actionUrl =
        text.match(BOOKING_LINK_RE)?.[0] ?? meetingLink ?? text.match(ANY_URL_RE)?.[0] ?? null;

      return {
        kind: 'action_required',
        company,
        eventType: eventType ?? 'interview',
        startDateTime: null,
        endDateTime: null,
        durationMinutes: null,
        location: null,
        meetingLink,
        deadline,
        actionUrl,
        additionalNotes: null,
        confidence: deadline || actionUrl ? 0.85 : 0.7,
      };
    }

    // ── Scheduled: a concrete date AND time are both required ──────────
    if (dates.length === 0 || times.length === 0) return null;

    // Multiple candidate dates/times mean the email is describing more than one
    // thing (a deadline plus a session, several options). Let the model decide.
    const distinctDays = new Set(dates.map((d) => `${d.year}-${d.month}-${d.day}`));
    const distinctTimes = new Set(times.map((t) => `${t.hour}:${t.minute}`));
    if (distinctDays.size > 1 || distinctTimes.size > 1) return null;

    const date = dates[0];
    const time = times[0];
    const start = zonedTimeToUtc(date.year, date.month, date.day, time.hour, time.minute, tz);

    const durationMatch = text.match(DURATION_RE);
    let durationMinutes: number | null = null;
    if (durationMatch) {
      const n = Number(durationMatch[1]);
      durationMinutes = /hour|hr/i.test(durationMatch[2]) ? n * 60 : n;
      if (durationMinutes <= 0 || durationMinutes > 8 * 60) durationMinutes = null;
    }

    // Without an interview-ish signal this is just a date in some email.
    if (!eventType && !meetingLink) return null;

    return {
      kind: 'scheduled',
      company,
      eventType: eventType ?? 'interview',
      startDateTime: start.toISOString(),
      endDateTime: null,
      durationMinutes,
      location: meetingLink ? 'Remote' : null,
      meetingLink,
      deadline: null,
      actionUrl: null,
      additionalNotes: null,
      confidence: meetingLink ? 0.9 : 0.8,
    };
  },
};
