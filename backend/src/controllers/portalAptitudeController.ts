import type { Context } from 'hono';
import { aptitudeService } from '../services/aptitudeService';

export async function portalStartAttempt(c: Context) {
  const testId = c.req.param('testId') || '';
  const user = c.get('user');
  const result = await aptitudeService.startCandidateAttempt(testId, user.id);

  if (!result.success) {
    return c.json(result, result.code === 'NOT_FOUND' ? 404 : 400);
  }
  return c.json(result, 200);
}

export async function portalSubmitAnswer(c: Context) {
  const attemptId = c.req.param('attemptId') || '';
  const body = await c.req.json().catch(() => ({}));
  const { questionId, selectedOptionId } = body;

  if (!questionId || !selectedOptionId) {
    return c.json({ success: false, error: 'questionId and selectedOptionId are required' }, 400);
  }

  const user = c.get('user');
  const result = await aptitudeService.submitQuestionAnswer(attemptId, user.id, questionId, selectedOptionId);
  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result, 200);
}

export async function portalFinishAttempt(c: Context) {
  const attemptId = c.req.param('attemptId') || '';
  const user = c.get('user');
  const result = await aptitudeService.finishCandidateAttempt(attemptId, user.id);

  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result, 200);
}

export async function portalListPublicTests(c: Context) {
  const result = await aptitudeService.listTests({ isPublicOnly: true, status: 'PUBLISHED' });
  return c.json(result);
}

export async function portalGetTest(c: Context) {
  const testId = c.req.param('testId') || '';
  const result = await aptitudeService.getTestForCandidate(testId);
  if (!result.success) {
    return c.json(result, 404);
  }
  return c.json(result, 200);
}

export async function portalGetAnalysis(c: Context) {
  const testId = c.req.param('testId') || '';
  const user = c.get('user');
  const result = await aptitudeService.getAttemptAnalysis(testId, user.id);

  if (!result.success) {
    const status = result.code === 'NOT_FOUND' ? 404 : result.code === 'NO_ATTEMPT' ? 404 : 400;
    return c.json(result, status);
  }
  return c.json(result, 200);
}
