import crypto from 'node:crypto';

export type CanonicalProblemType = 'STANDARD' | 'AI_ASSISTED' | 'PROMPT_ENGINEERING';

/**
 * Problems use AI_ASSISTED while the contest section uses AI_ASSISTED_CODE.
 * Keep the problem value canonical and translate only at the section boundary.
 */
export function canonicalProblemType(value: unknown): CanonicalProblemType | string {
  const normalized = String(value || 'STANDARD').trim().toUpperCase();
  if (normalized === 'AI_ASSISTED_CODE') return 'AI_ASSISTED';
  if (normalized === 'AI_ASSISTED') return 'AI_ASSISTED';
  if (normalized === 'PROMPT_ENGINEERING') return 'PROMPT_ENGINEERING';
  if (normalized === 'STANDARD') return 'STANDARD';
  return normalized;
}

export function isSectionProblemCompatible(sectionKind: string, problemType: unknown): boolean {
  const kind = String(sectionKind || '').trim().toUpperCase();
  const type = canonicalProblemType(problemType);
  if (kind === 'CODING') return type === 'STANDARD';
  if (kind === 'AI_ASSISTED_CODE') return type === 'AI_ASSISTED';
  if (kind === 'PROMPT_ENGINEERING') return type === 'PROMPT_ENGINEERING';
  return false;
}

function asTime(value: Date | string | number | null | undefined): number | null {
  if (value == null) return null;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

export function isAttemptExpired(
  attempt: { expiresAt?: Date | string | number | null; contestEndTime?: Date | string | number | null },
  now: Date | string | number = new Date(),
): boolean {
  const nowMs = asTime(now) ?? Date.now();
  const expiresAt = asTime(attempt.expiresAt);
  const contestEndTime = asTime(attempt.contestEndTime);
  return (expiresAt != null && expiresAt <= nowMs) || (contestEndTime != null && contestEndTime <= nowMs);
}

export interface CodingScoreRow {
  problemId?: string | null;
  sectionKind?: string | null;
  score?: number | string | null;
}

export interface SectionScoreRow {
  kind: string;
  score?: number | string | null;
  status?: string | null;
}

export interface UnifiedScore {
  /** Legacy `contestParticipations.score`: all non-MCQ points. */
  score: number;
  /** Legacy `contestParticipations.mcqScore`: MCQ points only. */
  mcqScore: number;
  /** Derived display/ranking total. Never persisted as a third additive bucket. */
  totalScore: number;
  sectionScores: Record<string, number>;
}

/**
 * Computes a single auditable total while preserving the legacy two-column
 * scoreboard. Judge0 submissions own STANDARD/CODING points; section attempts
 * own MCQ, AI-assisted, and prompt-engineering points. This prevents a code
 * submission and its section-attempt rollup from being counted twice.
 */
export function calculateUnifiedScore(input: {
  codingSubmissions: CodingScoreRow[];
  sectionAttempts: SectionScoreRow[];
}): UnifiedScore {
  const bestByProblem = new Map<string, number>();
  let anonymousCodingScore = 0;
  for (const row of input.codingSubmissions) {
    const kind = String(row.sectionKind || 'CODING').toUpperCase();
    if (kind !== 'CODING') continue;
    const value = Math.max(0, Number(row.score || 0));
    if (row.problemId) {
      bestByProblem.set(row.problemId, Math.max(bestByProblem.get(row.problemId) || 0, value));
    } else {
      anonymousCodingScore += value;
    }
  }

  const sectionScores: Record<string, number> = {};
  const codingScore = [...bestByProblem.values()].reduce((sum, value) => sum + value, anonymousCodingScore);
  if (codingScore > 0 || input.sectionAttempts.some((a) => String(a.kind).toUpperCase() === 'CODING')) {
    sectionScores.CODING = codingScore;
  }

  let mcqScore = 0;
  let otherSectionScore = 0;
  for (const attempt of input.sectionAttempts) {
    const kind = String(attempt.kind || '').toUpperCase();
    if (!['COMPLETED', 'TIMED_OUT'].includes(String(attempt.status || '').toUpperCase())) continue;
    const points = Number(attempt.score || 0);
    // Standard coding is owned by the Judge0 submission rollup above. A
    // section-attempt row may exist for navigation, but its score must not be
    // added a second time.
    if (kind === 'CODING') {
      sectionScores.CODING = codingScore;
      continue;
    }
    sectionScores[kind] = (sectionScores[kind] || 0) + points;
    if (kind === 'APTITUDE' || kind === 'TECHNICAL') {
      mcqScore += points;
    } else if (kind !== 'CODING') {
      otherSectionScore += points;
    }
  }

  const score = codingScore + otherSectionScore;
  return {
    score,
    mcqScore,
    totalScore: score + mcqScore,
    sectionScores,
  };
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(',')}}`;
}

export function buildPromptExecutionCacheKey(input: {
  problemId: string;
  testCaseId: string;
  promptText: string;
  input: string;
  evaluatorType: string;
  evaluatorConfig?: unknown;
  provider: string;
  model: string;
  configVersion: string;
  userId?: string | null;
  contestId?: string | null;
  attemptId?: string | null;
}): string {
  const canonical = stableJson({
    problemId: input.problemId,
    testCaseId: input.testCaseId,
    promptText: input.promptText.trim(),
    input: input.input.trim(),
    evaluatorType: input.evaluatorType.toUpperCase(),
    evaluatorConfig: input.evaluatorConfig ?? null,
    provider: input.provider,
    model: input.model,
    configVersion: input.configVersion,
    userId: input.userId ?? null,
    contestId: input.contestId ?? null,
    attemptId: input.attemptId ?? null,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}
