import type { Context } from 'hono';
import { contestService } from '../services/contestService';
import { successMessages } from '../constants/messages';
import { sendResult, sendCreated } from '../types/response';

// ----- Admin -----

export async function adminList(c: Context) {
  const result = await contestService.listAdmin(c.req.query(), c.get('user'));
  return sendResult(c, result, successMessages.contestsListed);
}

export async function adminGet(c: Context) {
  const includeDetails = c.req.query('includeDetails') === 'true';
  const result = await contestService.getAdmin(c.req.param('id') || '', includeDetails, c.get('user'));
  return sendResult(c, result, successMessages.contestFetched);
}

export async function adminCreate(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const userId = c.get('user').id;
  const result = await contestService.createAdmin(body, userId);
  return sendCreated(c, result, successMessages.contestCreated);
}

export async function adminUpdate(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await contestService.updateAdmin(c.req.param('id') || '', body, c.get('user'));
  return sendResult(c, result, successMessages.contestUpdated);
}

export async function adminDelete(c: Context) {
  const result = await contestService.deleteAdmin(c.req.param('id') || '', c.get('user'));
  return sendResult(c, result, successMessages.contestDeleted);
}

export async function adminUpdateStatus(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await contestService.updateStatus(c.req.param('id') || '', body, c.get('user'));
  return sendResult(c, result, successMessages.contestStatusUpdated);
}

export async function adminAddProblem(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await contestService.addProblem(c.req.param('id') || '', body, c.get('user'));
  return sendCreated(c, result, successMessages.problemAddedToContest);
}

export async function adminRemoveProblem(c: Context) {
  const result = await contestService.removeProblem(
    c.req.param('id') || '',
    c.req.param('problemId') || '',
    c.get('user')
  );
  return sendResult(c, result, successMessages.problemRemovedFromContest);
}

export async function adminGetParticipants(c: Context) {
  const result = await contestService.getParticipants(c.req.param('id') || '', c.req.query(), c.get('user'));
  return sendResult(c, result, successMessages.participantsFetched);
}

export async function adminGetLeaderboard(c: Context) {
  const result = await contestService.getLeaderboard(c.req.param('id') || '', c.req.query(), c.get('user'));
  return sendResult(c, result, successMessages.leaderboardFetched);
}

export async function adminExportResults(c: Context) {
  const result = await contestService.exportResultsAsCsv(c.req.param('id') || '', c.get('user'));
  if (!result.success) {
    return sendResult(c, result);
  }
  c.header('Content-Type', 'text/csv');
  c.header('Content-Disposition', 'attachment; filename="contest-results.csv"');
  return c.body(result.data as string);
}

// ----- Portal -----

export async function portalList(c: Context) {
  const user = c.get('user');
  const result = await contestService.listPublic(c.req.query(), user?.id ?? null);
  return sendResult(c, result, successMessages.contestsListed);
}

export async function portalGet(c: Context) {
  const user = c.get('user'); // optionalAuth
  const result = await contestService.getPublicBySlug(c.req.param('slug') || '', user?.id ?? null);
  return sendResult(c, result, successMessages.contestFetched);
}

export async function portalRegister(c: Context) {
  const user = c.get('user');
  const result = await contestService.registerUser(c.req.param('id') || '', user.id);
  return sendResult(c, result, successMessages.registeredForContest);
}

export async function portalFinish(c: Context) {
  const user = c.get('user');
  const result = await contestService.finishContest(c.req.param('id') || '', user.id);
  return sendResult(c, result, "Contest finished successfully");
}

export async function portalUnregister(c: Context) {
  const user = c.get('user');
  const result = await contestService.unregisterUser(c.req.param('id') || '', user.id);
  return sendResult(c, result, successMessages.unregisteredFromContest);
}

export async function portalLeaderboard(c: Context) {
  const result = await contestService.getLeaderboard(c.req.param('id') || '', c.req.query(), undefined, c.get('user'));
  return sendResult(c, result, successMessages.leaderboardFetched);
}

export async function portalMyContests(c: Context) {
  const user = c.get('user');
  const result = await contestService.getMyContests(user.id, c.req.query());
  return sendResult(c, result, successMessages.contestsListed);
}

export async function portalUpcoming(c: Context) {
  const user = c.get('user');
  const result = await contestService.getUpcoming(user?.id ?? null);
  return sendResult(c, result, successMessages.contestsListed);
}

export async function portalRunning(c: Context) {
  const user = c.get('user');
  const result = await contestService.getRunning(user?.id ?? null);
  return sendResult(c, result, successMessages.contestsListed);
}
