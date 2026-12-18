export function getAttemptDeadline(
  startedAt: Date | string,
  durationMinutes: number,
): Date {
  const start = new Date(startedAt).getTime();
  return new Date(start + Math.max(0, Number(durationMinutes) || 0) * 60_000);
}

export function isAttemptExpired(
  startedAt: Date | string,
  durationMinutes: number,
  now: Date = new Date(),
): boolean {
  return now.getTime() >= getAttemptDeadline(startedAt, durationMinutes).getTime();
}
