import type { Context } from 'hono';
import { analyticsService } from '../services/analyticsService';
import { sendResult } from '../types/response';

export async function adminDashboardStats(c: Context) {
  const result = await analyticsService.getDashboardStats();
  return sendResult(c, result, 'Dashboard stats fetched successfully');
}

export async function adminSubmissionStats(c: Context) {
  const result = await analyticsService.getSubmissionStats(c.req.query());
  return sendResult(c, result, 'Submission stats fetched successfully');
}

export async function adminProblemStats(c: Context) {
  const result = await analyticsService.getProblemStats();
  return sendResult(c, result, 'Problem stats fetched successfully');
}
