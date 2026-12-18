export const MIN_QUESTION_TIME_LIMIT_MINUTES = 1;
export const MAX_QUESTION_TIME_LIMIT_MINUTES = 60 * 24 * 14;

function timestamp(value: Date | string | number | null | undefined): number | null {
  if (value == null) return null;
  const parsed = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

/** The contest override wins; otherwise the question's saved default applies. */
export function getQuestionAssessmentLimit(
  contestOverride: number | string | null | undefined,
  questionDefault: number | string | null | undefined,
): number | null {
  const selected = contestOverride ?? questionDefault;
  if (selected == null || selected === '') return null;
  const value = Number(selected);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Candidate assessment time may never outlive either the scheduled contest
 * window or the explicitly configured overall duration.
 */
export function getContestAssessmentDeadline(
  contest: { startTime?: Date | string | number | null; endTime?: Date | string | number | null; duration?: number | string | null },
): Date | null {
  const deadlines: number[] = [];
  const scheduledEnd = timestamp(contest.endTime);
  if (scheduledEnd != null) deadlines.push(scheduledEnd);

  const start = timestamp(contest.startTime);
  const duration = Number(contest.duration);
  if (start != null && Number.isFinite(duration) && duration > 0) {
    deadlines.push(start + duration * 60_000);
  }

  if (deadlines.length === 0) return null;
  return new Date(Math.min(...deadlines));
}

export function getQuestionAssessmentDeadline(input: {
  startedAt: Date | string | number;
  timeLimitMinutes: number | string | null | undefined;
  sectionExpiresAt?: Date | string | number | null;
  contestDeadline?: Date | string | number | null;
}): Date | null {
  const started = timestamp(input.startedAt);
  if (started == null) return null;

  const deadlines: number[] = [];
  const timeLimit = Number(input.timeLimitMinutes);
  if (input.timeLimitMinutes != null && Number.isFinite(timeLimit) && timeLimit > 0) {
    deadlines.push(started + timeLimit * 60_000);
  }

  const sectionDeadline = timestamp(input.sectionExpiresAt);
  if (sectionDeadline != null) deadlines.push(sectionDeadline);
  const contestDeadline = timestamp(input.contestDeadline);
  if (contestDeadline != null) deadlines.push(contestDeadline);

  return deadlines.length > 0 ? new Date(Math.min(...deadlines)) : null;
}

export function isQuestionAssessmentExpired(
  expiresAt: Date | string | number | null | undefined,
  now: Date | string | number = new Date(),
): boolean {
  const expires = timestamp(expiresAt);
  const current = timestamp(now) ?? Date.now();
  return expires != null && expires <= current;
}
