import moment from 'moment-timezone';

/**
 * Timezone helpers for interpreting the naive date/times found in emails.
 *
 * "Your interview is scheduled on 28-07-2026 at 6:00 PM" carries no offset. The
 * only correct reading is "6 PM in the recipient's timezone" — parsing it as UTC
 * silently shifts an Indian user's 6 PM interview to 11:30 PM.
 *
 * Backed by moment-timezone, so DST transitions and historical offset changes
 * come from the IANA database rather than from arithmetic we maintain here.
 */

/** True if the string already pins an offset (`Z`, `+05:30`, `-08:00`). */
export function hasExplicitOffset(value: string): boolean {
  return /(?:Z|[+-]\d{2}:?\d{2})\s*$/.test(value.trim());
}

/** True if `timeZone` is a zone moment-timezone actually knows. */
export function isValidTimeZone(timeZone: string): boolean {
  return !!moment.tz.zone(timeZone);
}

/**
 * Build a UTC Date from wall-clock components interpreted in `timeZone`.
 *
 * @param month 1-12 (not the 0-based month JS Date uses)
 */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  timeZone = 'UTC'
): Date {
  const zone = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  // moment.tz with an array reads the parts as wall-clock time *in that zone*.
  return moment.tz([year, month - 1, day, hour, minute, 0], zone).toDate();
}

/**
 * Parse an ISO-ish datetime, applying `timeZone` only when the string itself
 * carries no offset. Returns null for anything unparseable.
 */
export function parseDateTimeInZone(value: string, timeZone: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  // An explicit offset is authoritative — never re-interpret it.
  if (hasExplicitOffset(trimmed)) {
    const parsed = moment.parseZone(trimmed);
    return parsed.isValid() ? parsed.toDate() : null;
  }

  const zone = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  const parsed = moment.tz(
    trimmed,
    [
      moment.ISO_8601,
      'YYYY-MM-DD HH:mm:ss',
      'YYYY-MM-DD HH:mm',
      'YYYY-MM-DD',
    ],
    zone
  );

  return parsed.isValid() ? parsed.toDate() : null;
}

/** Format an instant for display/logging in a zone. */
export function formatInZone(date: Date, timeZone: string, format = 'YYYY-MM-DD HH:mm z'): string {
  const zone = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  return moment(date).tz(zone).format(format);
}
