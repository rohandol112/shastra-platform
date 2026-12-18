import type { Context } from 'hono';
import { contestAnalyticsService } from '../services/contestAnalyticsService';

function fail(c: Context, result: { error: string; code: string }) {
  return c.json({ ...result, message: result.error }, result.code === 'NOT_FOUND' ? 404 : 400);
}

/** Section -> topic -> question review for the whole cohort. */
export async function adminContestAnalysis(c: Context) {
  const result = await contestAnalyticsService.getAnalysis(c.req.param('id') || '');
  if (!result.success) return fail(c, result);
  return c.json(result);
}

/** Per-student marks, split by section and topic. */
export async function adminStudentBreakdown(c: Context) {
  const result = await contestAnalyticsService.getStudentBreakdown(c.req.param('id') || '');
  if (!result.success) return fail(c, result);
  return c.json(result);
}

export async function adminExportResults(c: Context) {
  const result = await contestAnalyticsService.exportCsv(c.req.param('id') || '');
  if (!result.success) return fail(c, result);

  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="${result.data.filename}"`);
  // BOM so Excel opens UTF-8 question text correctly instead of mojibake.
  return c.body('﻿' + result.data.csv);
}
