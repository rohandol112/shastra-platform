import type { Context } from 'hono';
import { assessmentAccessService, AssessmentAccessError } from '../services/assessment/assessmentAccessService';
import { assessmentDraftService, type AssessmentDraftKind } from '../services/assessment/assessmentDraftService';

const KIND_TO_TYPE: Record<AssessmentDraftKind, string[]> = {
  CODE: ['STANDARD', 'AI_ASSISTED'],
  PROMPT: ['PROMPT_ENGINEERING'],
};

function fail(c: Context, error: unknown, status = 400) {
  if (error instanceof AssessmentAccessError) {
    return c.json({ success: false, error: error.message, message: error.message, code: error.code }, error.status as any);
  }
  const message = error instanceof Error ? error.message : String(error);
  return c.json({ success: false, error: message, message, code: 'INVALID_INPUT' }, status as any);
}

async function resolveDraftAccess(c: Context, input: { problemId?: string; contestId?: string | null; sectionId?: string | null; attemptId?: string | null; kind?: string }) {
  const user = c.get('user');
  const kind = String(input.kind || '').toUpperCase() as AssessmentDraftKind;
  if (!['CODE', 'PROMPT'].includes(kind)) throw new Error('kind must be CODE or PROMPT');
  if (!input.problemId) throw new Error('problemId is required');
  const access = await assessmentAccessService.resolve({
    userId: user.id,
    userRole: user.role,
    contestId: input.contestId || null,
    sectionId: input.sectionId || null,
    attemptId: input.attemptId || null,
    problemId: input.problemId,
    requiredProblemType: KIND_TO_TYPE[kind],
    requireActive: Boolean(input.contestId || input.sectionId || input.attemptId),
    requireAttempt: Boolean(input.sectionId || input.attemptId),
    allowPractice: true,
  });
  return { user, kind, access };
}

export async function portalGetDraft(c: Context) {
  try {
    const resolved = await resolveDraftAccess(c, {
      problemId: c.req.query('problemId'),
      contestId: c.req.query('contestId') || null,
      sectionId: c.req.query('sectionId') || null,
      attemptId: c.req.query('attemptId') || null,
      kind: c.req.query('kind'),
    });
    const draft = await assessmentDraftService.get({
      userId: resolved.user.id,
      problemId: resolved.access.problem!.id,
      contestId: resolved.access.contest?.id ?? null,
      sectionId: resolved.access.section?.id ?? null,
      attemptId: resolved.access.attempt?.id ?? null,
      kind: resolved.kind,
    });
    return c.json({ success: true, data: { draft } });
  } catch (err) {
    return fail(c, err, err instanceof AssessmentAccessError ? err.status : 400);
  }
}

export async function portalSaveDraft(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  try {
    const resolved = await resolveDraftAccess(c, body);
    if (!body.content || typeof body.content !== 'object' || Array.isArray(body.content)) throw new Error('content must be a JSON object');
    if (JSON.stringify(body.content).length > 250_000) throw new Error('Draft content is too large');
    const draft = await assessmentDraftService.save({
      userId: resolved.user.id,
      problemId: resolved.access.problem!.id,
      contestId: resolved.access.contest?.id ?? null,
      sectionId: resolved.access.section?.id ?? null,
      attemptId: resolved.access.attempt?.id ?? null,
      kind: resolved.kind,
      content: body.content,
    });
    return c.json({ success: true, data: { draft } });
  } catch (err) {
    return fail(c, err, err instanceof AssessmentAccessError ? err.status : 400);
  }
}
