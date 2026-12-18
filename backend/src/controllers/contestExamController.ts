import type { Context } from 'hono';
import { contestExamService } from '../services/contestExamService';

// `as const` keeps these as literal types — Hono's c.json only accepts a
// literal status code, not a widened `number`.
const STATUS = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  NOT_REGISTERED: 403,
  SECTION_CLOSED: 409,
  SECTION_EXPIRED: 409,
  QUESTION_EXPIRED: 409,
  CONTEST_ENDED: 409,
  NOT_STARTED: 409,
  SECTION_LOCKED: 409,
} as const;

function fail(c: Context, result: { error: string; code: string }) {
  // Mirror `error` into `message`: the web client reads `message` and otherwise
  // shows a bare "Request failed with status N".
  const status = STATUS[result.code as keyof typeof STATUS] ?? 400;
  return c.json({ ...result, message: result.error }, status);
}

/** Every section of a contest with this student's progress through each. */
export async function portalGetPaper(c: Context) {
  const contestId = c.req.param('id') || '';
  const user = c.get('user');
  const result = await contestExamService.getPaper(contestId, user?.id);
  if (!result.success) return fail(c, result);
  return c.json(result);
}

/** Opens or resumes one MCQ section and returns its questions (no answer key). */
export async function portalOpenSection(c: Context) {
  const contestId = c.req.param('id') || '';
  const kind = (c.req.param('kind') || '').toUpperCase();
  const user = c.get('user');
  const result = await contestExamService.openSection(contestId, kind, user?.id);
  if (!result.success) return fail(c, result);
  return c.json(result);
}

/** Starts or resumes the server-authoritative timer for one assessment item. */
export async function portalStartQuestion(c: Context) {
  const attemptId = c.req.param('attemptId') || '';
  const itemType = c.req.param('itemType') || '';
  const itemId = c.req.param('itemId') || '';
  const user = c.get('user');
  const result = await contestExamService.startQuestion(attemptId, user?.id, itemType, itemId);
  if (!result.success) return fail(c, result);
  return c.json(result);
}

export async function portalAnswer(c: Context) {
  const attemptId = c.req.param('attemptId') || '';
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const result = await contestExamService.answer(attemptId, user?.id, {
    questionId: body?.questionId,
    selectedOptionId: body?.selectedOptionId ?? null,
    timeSpentSeconds: Number(body?.timeSpentSeconds) || 0,
  });
  if (!result.success) return fail(c, result);
  return c.json(result);
}

export async function portalFinishSection(c: Context) {
  const attemptId = c.req.param('attemptId') || '';
  const user = c.get('user');
  const result = await contestExamService.finishSection(attemptId, user?.id);
  if (!result.success) return fail(c, result);
  return c.json(result);
}
