import type { Context } from 'hono';
import { submissionService } from '../services/submissionService';
import { successMessages } from '../constants/messages';
import { sendResult, sendCreated } from '../types/response';

// ----- Admin -----

export async function adminList(c: Context) {
  const result = await submissionService.listAdmin(c.req.query(), c.get('user'));
  return sendResult(c, result, successMessages.submissionsListed);
}

export async function adminGet(c: Context) {
  const result = await submissionService.getAdmin(c.req.param('id') || '', c.get('user'));
  return sendResult(c, result, successMessages.submissionFetched);
}

export async function adminDelete(c: Context) {
  const result = await submissionService.deleteAdmin(c.req.param('id') || '', c.get('user'));
  return sendResult(c, result, successMessages.submissionDeleted);
}

export async function adminRejudge(c: Context) {
  const result = await submissionService.rejudgeAdmin(c.req.param('id') || '', c.get('user'));
  return sendResult(c, result, successMessages.submissionRejudged);
}

// ----- Portal -----

export async function portalList(c: Context) {
  const userId = c.get('user').id;
  const result = await submissionService.listPublic(c.req.query(), userId);
  return sendResult(c, result, successMessages.submissionsListed);
}

export async function portalGet(c: Context) {
  const userId = c.get('user').id;
  const result = await submissionService.getPublic(c.req.param('id') || '', userId);
  return sendResult(c, result, successMessages.submissionFetched);
}

export async function portalCreate(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const user = c.get('user');
  const result = await submissionService.createPublic(body, user);
  return sendCreated(c, result, successMessages.submissionCreated);
}

export async function portalRun(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const userId = c.get('user').id;
  const result = await submissionService.runPublic(body, userId);
  return sendResult(c, result, successMessages.codeExecuted);
}

export async function portalRunSamples(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await submissionService.runSamplesPublic(body, c.get('user'));
  return sendResult(c, result, successMessages.codeExecuted);
}

export async function portalGetRun(c: Context) {
  const userId = c.get('user').id;
  const result = await submissionService.getRunResult(c.req.param('runId') || '', userId);
  return sendResult(c, result, successMessages.codeExecuted);
}
