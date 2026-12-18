import type { Context } from 'hono';
import { authService } from '../services/authService';
import { successMessages } from '../constants/messages';
import { sendResult, sendCreated } from '../types/response';

// Admin Controllers
export async function adminLogin(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await authService.loginAdmin(body);
  return sendResult(c, result, successMessages.loggedIn);
}

// Portal Controllers
export async function portalLogin(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await authService.loginPortal(body);
  return sendResult(c, result, successMessages.loggedIn);
}

export async function portalRegister(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await authService.registerPortal(body);
  return sendCreated(c, result, successMessages.registered);
}

export async function getProfile(c: Context) {
  const user = c.get('user');
  const result = await authService.getProfile(user.id);
  return sendResult(c, result, successMessages.profileFetched);
}

export async function changePassword(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const user = c.get('user');
  const result = await authService.changePassword(user.id, body);
  return sendResult(c, result, successMessages.passwordChanged);
}
