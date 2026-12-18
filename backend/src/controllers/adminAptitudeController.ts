import type { Context } from 'hono';
import { aptitudeService } from '../services/aptitudeService';

export async function adminCreateQuestion(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const user = c.get('user');
  const result = await aptitudeService.createQuestion({
    ...body,
    createdBy: user?.id,
  });

  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result, 201);
}

export async function adminListQuestions(c: Context) {
  const result = await aptitudeService.listQuestions();
  return c.json(result);
}

export async function adminUpdateQuestion(c: Context) {
  const id = c.req.param('id') || '';
  const body = await c.req.json().catch(() => ({}));
  const result = await aptitudeService.updateQuestion(id, body);

  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result, 200);
}

export async function adminCreateTest(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const user = c.get('user');
  const result = await aptitudeService.createTest({
    ...body,
    createdBy: user?.id,
  });

  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result, 201);
}

export async function adminDeleteQuestion(c: Context) {
  const id = c.req.param('id') || '';
  const result = await aptitudeService.deleteQuestion(id);
  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result, 200);
}

export async function adminDeleteTest(c: Context) {
  const id = c.req.param('id') || '';
  const result = await aptitudeService.deleteTest(id);
  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result, 200);
}

export async function adminToggleTestPublish(c: Context) {
  const id = c.req.param('id') || '';
  const body = await c.req.json().catch(() => ({}));
  const result = await aptitudeService.toggleTestPublish(id, Boolean(body.isPublic));
  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result, 200);
}

export async function adminUpdateTest(c: Context) {
  const id = c.req.param('id') || '';
  const body = await c.req.json().catch(() => ({}));
  const result = await aptitudeService.updateTest(id, body);
  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result, 200);
}

export async function adminRegradeTest(c: Context) {
  const id = c.req.param('id') || '';
  const result = await aptitudeService.regradeTestSubmissions(id);
  if (!result.success) {
    return c.json(result, 400);
  }
  return c.json(result, 200);
}

export async function adminListTests(c: Context) {
  const status = c.req.query('status');
  const result = await aptitudeService.listTests({ status });
  return c.json(result);
}
