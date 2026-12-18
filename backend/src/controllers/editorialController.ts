import type { Context } from 'hono';
import { editorialService } from '../services/editorialService';
import { sendResult } from '../types/response';

// Admin Controllers
export async function adminList(c: Context) {
  const result = await editorialService.listAdmin(c.req.query(), c.get('user'));
  return sendResult(c, result, 'Editorials fetched successfully');
}

export async function adminGet(c: Context) {
  const result = await editorialService.getAdmin(c.req.param('id') || '', c.get('user'));
  return sendResult(c, result, 'Editorial fetched successfully');
}

export async function adminCreate(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await editorialService.createAdmin(body, c.get('user'));
  return sendResult(c, result, 'Editorial created successfully');
}

// Portal Controllers
export async function portalGet(c: Context) {
  // editorialService only exposes getPublicByProblemId — the old getPublic
  // call was a guaranteed runtime TypeError.
  const result = await editorialService.getPublicByProblemId(c.req.param('problemId') || '', c.get('user'));
  return sendResult(c, result, 'Editorial fetched successfully');
}
