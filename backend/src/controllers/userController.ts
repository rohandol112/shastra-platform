import type { Context } from 'hono';
import { userService } from '../services/userService';
import { successMessages } from '../constants/messages';
import { sendResult } from '../types/response';

// ----- Admin -----

export async function adminList(c: Context) {
  const result = await userService.getUsers(c.req.query());
  return sendResult(c, result, successMessages.usersListed);
}

export async function adminGet(c: Context) {
  const result = await userService.getUser(c.req.param('id') || '');
  return sendResult(c, result, successMessages.userFetched);
}

export async function adminUpdate(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const currentUserId = c.get('user').id;
  const result = await userService.updateUser(c.req.param('id') || '', body, currentUserId);
  return sendResult(c, result, successMessages.userUpdated);
}

export async function adminUpdateRole(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const currentUserId = c.get('user').id;
  const result = await userService.updateUserRole(c.req.param('id') || '', body?.role, currentUserId);
  return sendResult(c, result, successMessages.userRoleUpdated);
}

export async function adminActivate(c: Context) {
  const currentUserId = c.get('user').id;
  const result = await userService.activateUser(c.req.param('id') || '', currentUserId);
  return sendResult(c, result, successMessages.userStatusUpdated);
}

export async function adminDeactivate(c: Context) {
  const currentUserId = c.get('user').id;
  const result = await userService.deactivateUser(c.req.param('id') || '', currentUserId);
  return sendResult(c, result, successMessages.userStatusUpdated);
}

export async function adminDelete(c: Context) {
  const currentUserId = c.get('user').id;
  const result = await userService.deleteUser(c.req.param('id') || '', currentUserId);
  return sendResult(c, result, successMessages.userDeleted);
}

export async function adminResetPassword(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await userService.adminResetPassword(c.req.param('id') || '', body);
  return sendResult(c, result, 'Password reset successfully');
}

// ----- Portal -----

export async function portalGetProfile(c: Context) {
  const result = await userService.getPublicProfile(c.req.param('username') || '');
  return sendResult(c, result, successMessages.userFetched);
}

export async function portalGetLeaderboard(c: Context) {
  const result = await userService.getGlobalLeaderboard(c.req.query());
  return sendResult(c, result, successMessages.leaderboardFetched);
}

export async function portalGetCurrentUser(c: Context) {
  const user = c.get('user');
  const result = await userService.getCurrentUserProfile(user.id);
  return sendResult(c, result, successMessages.userFetched);
}

export async function portalUpdateProfile(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const user = c.get('user');
  const result = await userService.updateProfile(user.id, body);
  return sendResult(c, result, successMessages.userUpdated);
}

export async function portalGetActivity(c: Context) {
  const user = c.get('user');
  const result = await userService.getActivity(user.id, c.req.query('months'));
  return sendResult(c, result, successMessages.activityFetched);
}

export async function portalGetRank(c: Context) {
  const user = c.get('user');
  const result = await userService.getRank(user.id);
  return sendResult(c, result, successMessages.rankFetched);
}
