import type { Context } from 'hono';
import { problemService } from '../services/problemService';
import { importService } from '../services/importService';
import { successMessages } from '../constants/messages';
import { sendResult, sendCreated } from '../types/response';

// ----- Admin -----

export async function adminList(c: Context) {
  const user = c.get('user');
  const result = await problemService.listAdmin(c.req.query(), user);
  return sendResult(c, result, successMessages.problemsListed);
}

export async function adminGet(c: Context) {
  const includeTestCases = c.req.query('includeTestCases') === 'true';
  const result = await problemService.getAdmin(c.req.param('id') || '', includeTestCases, c.get('user'));
  return sendResult(c, result, successMessages.problemFetched);
}

export async function adminCreate(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const user = c.get('user');
  const result = await problemService.createAdmin(body, user);
  return sendCreated(c, result, successMessages.problemCreated);
}

export async function adminUpdate(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await problemService.updateAdmin(c.req.param('id') || '', body, c.get('user'));
  return sendResult(c, result, successMessages.problemUpdated);
}

export async function adminDelete(c: Context) {
  const result = await problemService.deleteAdmin(c.req.param('id') || '', c.get('user'));
  return sendResult(c, result, successMessages.problemDeleted);
}

export async function adminBulkUpload(c: Context) {
  const body = await c.req.parseBody();
  const file = body['file'];
  if (!(file instanceof File)) {
    return sendResult(c, { success: false, message: 'No file provided', code: 'VALIDATION_ERROR' });
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const userId = c.get('user').id;

  const result = await problemService.bulkUpload(userId, buffer, c.get('user').collegeId);
  return sendCreated(c, result, successMessages.problemCreated);
}

// ----- Import (admin) -----

export async function adminImportProblems(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await importService.importProblems(body, c.get('user'));
  return sendCreated(c, result, 'Problems imported');
}

export async function adminImportFetch(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await importService.fetchAndImport(body, c.get('user'));
  return sendCreated(c, result, 'Problems imported');
}

// ----- Test cases (admin) -----

export async function adminAddTestCase(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await problemService.addTestCase(c.req.param('id') || '', body, c.get('user'));
  return sendCreated(c, result, successMessages.testCaseCreated);
}

export async function adminAddTestCasesBulk(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await problemService.addTestCasesBulk(c.req.param('id') || '', body, c.get('user'));
  return sendCreated(c, result, successMessages.testCaseCreated);
}

export async function adminGetTestCases(c: Context) {
  const result = await problemService.getTestCases(c.req.param('id') || '', c.get('user'));
  return sendResult(c, result, successMessages.testCasesFetched);
}

export async function adminUpdateTestCase(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await problemService.updateTestCase(c.req.param('testCaseId') || '', body, c.get('user'));
  return sendResult(c, result, successMessages.testCaseUpdated);
}

export async function adminDeleteTestCase(c: Context) {
  const result = await problemService.deleteTestCase(c.req.param('testCaseId') || '', c.get('user'));
  return sendResult(c, result, successMessages.testCaseDeleted);
}

export async function adminGenerateTestCases(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const userId = c.get('user').id;
  const result = await problemService.generateTestCases(c.req.param('id') || '', userId, body, c.get('user'));
  return sendResult(c, result, successMessages.testCaseGenerationQueued);
}

export async function adminGenerateFromSolution(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const userId = c.get('user').id;
  const result = await problemService.generateTestCasesFromSolution(c.req.param('id') || '', userId, body, c.get('user'));
  return sendResult(c, result, successMessages.testCaseGenerationQueued);
}

export async function adminPreviewInputSpec(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await problemService.previewInputSpec(body);
  return sendResult(c, result, successMessages.testCaseGenerationQueued);
}

export async function adminGetGenerateJob(c: Context) {
  const userId = c.get('user').id;
  const result = await problemService.getGenerateJobResult(c.req.param('jobId') || '', userId);
  return sendResult(c, result, successMessages.testCaseGenerationQueued);
}

export async function adminExportTestCasesZip(c: Context) {
  const result = await problemService.exportTestCasesZip(c.req.param('id') || '', c.get('user'));
  if (!result.success) return sendResult(c, result);
  c.header('Content-Type', 'application/zip');
  c.header('Content-Disposition', 'attachment; filename="testcases.zip"');
  return c.body(new Uint8Array(result.data as Buffer));
}

// ----- Portal -----

export async function portalList(c: Context) {
  const user = c.get('user'); // set by optionalAuth when a token is present
  const result = await problemService.listPublic(c.req.query(), user ?? null);
  return sendResult(c, result, successMessages.problemsListed);
}

export async function portalGet(c: Context) {
  const user = c.get('user');
  const result = await problemService.getPublicBySlug(
    c.req.param('slug') || '',
    user?.id ?? null,
    user?.role ?? null,
    user?.collegeId ?? null
  );
  return sendResult(c, result, successMessages.problemFetched);
}

export async function portalTags(c: Context) {
  const result = await problemService.getTags();
  return sendResult(c, result, successMessages.tagsFetched);
}

export async function portalSolved(c: Context) {
  const user = c.get('user');
  const result = await problemService.getSolved(user.id);
  return sendResult(c, result, successMessages.solvedFetched);
}
