import type { Context } from 'hono';
import { plagiarismService } from '../services/plagiarism/plagiarismService';
import { sendResult } from '../types/response';

export async function scanContest(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const user = c.get('user');
  const result = await plagiarismService.scanContest(String(body.contestId || ''), user);
  return sendResult(c, result, 'Plagiarism scan started.');
}

export async function getScanJob(c: Context) {
  const userId = c.get('user').id;
  const result = await plagiarismService.getScanJob(c.req.param('jobId') || '', userId);
  return sendResult(c, result, 'Scan status.');
}

export async function listContests(c: Context) {
  const result = await plagiarismService.listContests(c.get('user'));
  return sendResult(c, result, 'Contests fetched.');
}

export async function listReports(c: Context) {
  const result = await plagiarismService.listReports(c.req.param('contestId') || '', c.req.query(), c.get('user'));
  return sendResult(c, result, 'Reports fetched.');
}

export async function getReport(c: Context) {
  const result = await plagiarismService.getReport(c.req.param('id') || '', c.get('user'));
  return sendResult(c, result, 'Report fetched.');
}

export async function resolveReport(c: Context) {
  const body = await c.req.json().catch(() => ({}));
  const result = await plagiarismService.resolveReport(c.req.param('id') || '', String(body.status || ''), c.get('user'));
  return sendResult(c, result, 'Report updated.');
}
