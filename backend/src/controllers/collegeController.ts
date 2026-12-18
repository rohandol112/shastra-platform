import type { Context } from 'hono';
import { collegeService } from '../services/collegeService';
import { sendResult, sendCreated } from '../types/response';

export async function createCollege(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const userId = c.get('user').id;
  const result = await collegeService.createCollege(body, userId);
  return sendCreated(c, result, 'College created successfully');
}

export async function listColleges(c: Context) {
  const result = await collegeService.listColleges();
  return sendResult(c, result, 'Colleges fetched successfully');
}

export async function createStaff(c: Context) {
  const collegeId = c.req.param('id') || '';
  const body = await c.req.json().catch(() => ({}));
  const result = await collegeService.createStaff(collegeId, body);
  return sendResult(c, result, 'Staff created successfully');
}

export async function bulkCreateStudents(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const staff = c.get('user');
  const result = await collegeService.bulkCreateStudents(body, staff);
  return sendCreated(c, result, 'Students imported');
}

export async function listStudents(c: Context) {
  const staff = c.get('user');
  const result = await collegeService.listStudents(c.req.query(), staff);
  return sendResult(c, result, 'Students fetched successfully');
}
