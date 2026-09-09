import axios from 'axios';
import { fetchLeetCode } from './external/leetcodeScraper';
import { fetchCodeforces } from './external/codeforcesScraper';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import problemRepo from '../repositories/problemRepository';
import { errorCodes, errorMessages } from '../constants/messages';
import { parseInput } from '../validations/authMappers';
import {
  importProblemsSchema,
  importFetchSchema,
  normalizedProblemSchema,
  type NormalizedProblem,
} from '../validations/importValidation';
import { fail, ok, type ServiceResult } from '../types/serviceResult';
import type { AuthorizationUser } from '../utils/authorization';

function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || `problem-${Date.now()}`
  );
}

interface ImportSummary {
  created: { id: string; title: string; slug: string; testCases: number }[];
  skipped: { title: string; reason: string }[];
}

async function createOne(problem: NormalizedProblem, user: AuthorizationUser, publish: boolean, summary: ImportSummary) {
  // Uniquify the slug instead of failing the whole batch on a collision.
  const baseSlug = problem.slug || slugify(problem.title);
  let slug = baseSlug;
  let counter = 1;
  while (await problemRepo.slugExists(slug)) {
    slug = `${baseSlug}-${counter}`;
    counter += 1;
    if (counter > 50) {
      summary.skipped.push({ title: problem.title, reason: 'Could not find a free slug' });
      return;
    }
  }

  // Keep provenance visible in the statement footer.
  const attribution = problem.sourceUrl
    ? `\n\n---\nSource: ${problem.source} — ${problem.sourceUrl}`
    : problem.source !== 'custom'
      ? `\n\n---\nSource: ${problem.source}`
      : '';

  const created = await problemRepo.create({
    title: problem.title,
    slug,
    statement: problem.statement + attribution,
    difficulty: problem.difficulty,
    tags: problem.tags,
    inputFormat: problem.inputFormat ?? null,
    outputFormat: problem.outputFormat ?? null,
    constraints: problem.constraints ?? null,
    solutionApproach: problem.solutionApproach ?? null,
    examples: JSON.stringify(problem.examples ?? []),
    hints: problem.hints ?? null,
    timeLimit: problem.timeLimit,
    memoryLimit: problem.memoryLimit,
    questionTimeLimitMinutes: problem.questionTimeLimitMinutes ?? null,
    sourceLimit: problem.sourceLimit ?? 50_000,
    isPublic: publish,
    type: problem.type,
    aiSubtype: problem.aiSubtype ?? null,
    aiEnabled: problem.aiEnabled ?? false,
    aiTokenBudget: problem.aiTokenBudget ?? null,
    aiSystemPrompt: problem.aiSystemPrompt ?? null,
    aiAllowedFullCode: problem.aiAllowedFullCode ?? false,
    // JSONB stores either one language-neutral scaffold or a map such as
    // { "cpp": "...", "python": "...", "java": "..." }.
    starterCode: problem.starterCode == null ? null : JSON.stringify(problem.starterCode),
    createdBy: user.id,
    collegeId: user.collegeId || null,
  });

  let testCaseCount = 0;
  if (problem.testCases.length > 0) {
    await problemRepo.createManyTestCases(
      problem.testCases.map((tc, index) => ({
        problemId: created.id,
        input: tc.input,
        expectedOutput: tc.expectedOutput,
        isHidden: tc.isHidden,
        points: tc.points,
        explanation: tc.explanation ?? null,
        evaluatorType: tc.evaluatorType,
        evaluatorConfig: tc.evaluatorConfig ?? null,
        orderIndex: tc.orderIndex ?? index,
      }))
    );
    testCaseCount = problem.testCases.length;
  }

  summary.created.push({ id: created.id, title: created.title, slug: created.slug, testCases: testCaseCount });
}

export const importService = {
  /** Import problems already in the normalized format (pasted JSON, etc.). */
  async importProblems(input: unknown, user: AuthorizationUser): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(importProblemsSchema, input);
    if (!parsed.ok) return parsed.result;
    const { problems, publish } = parsed.data;

    const summary: ImportSummary = { created: [], skipped: [] };
    for (const problem of problems) {
      try {
        await createOne(problem, user, publish, summary);
      } catch (err) {
        logger.warn(
          { title: problem.title, err: err instanceof Error ? err.message : String(err) },
          'import: problem failed'
        );
        summary.skipped.push({
          title: problem.title,
          reason: err instanceof Error ? err.message.slice(0, 160) : 'insert failed',
        });
      }
    }

    return ok({
      imported: summary.created.length,
      skipped: summary.skipped.length,
      problems: summary.created,
      errors: summary.skipped,
    });
  },

  /**
   * Fetch problems directly from LeetCode or Codeforces APIs and import them.
   */
  async fetchAndImport(input: unknown, user: AuthorizationUser): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(importFetchSchema, input);
    if (!parsed.ok) return parsed.result;
    const { source, refs, publish } = parsed.data;

    let fetched: unknown[] = [];
    try {
      const fetcher = source === 'leetcode' ? fetchLeetCode : source === 'codeforces' ? fetchCodeforces : null;
      if (!fetcher) {
        return fail(errorCodes.validationError, 'Unsupported source for direct fetching.');
      }

      // Process in chunks of 3 to avoid rate limits
      const chunkSize = 3;
      for (let i = 0; i < refs.length; i += chunkSize) {
        const chunk = refs.slice(i, i + chunkSize);
        const promises = chunk.map((ref) => fetcher(ref));
        const results = await Promise.all(promises);
        fetched.push(...results);
        
        // Wait 500ms between chunks if not the last chunk
        if (i + chunkSize < refs.length) {
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }
    } catch (err: any) {
      logger.error({ source, err: err.message }, 'import: fetching problem failed');
      return fail(errorCodes.judgeUnavailable, err.message || 'Failed to fetch problem(s). Try again later.');
    }

    if (fetched.length === 0) {
      return fail(errorCodes.notFound, 'The scrapers returned no problems for those references.');
    }

    // Validate each problem individually so one malformed item doesn't sink the batch.
    const summary: ImportSummary = { created: [], skipped: [] };
    for (const raw of fetched) {
      const validated = normalizedProblemSchema.safeParse(raw);
      if (!validated.success) {
        const title = (raw as { title?: string })?.title ?? 'Unknown problem';
        summary.skipped.push({ title, reason: 'Invalid format from import API' });
        continue;
      }
      try {
        await createOne({ ...validated.data, source }, user, publish, summary);
      } catch (err) {
        summary.skipped.push({
          title: validated.data.title,
          reason: err instanceof Error ? err.message.slice(0, 160) : 'insert failed',
        });
      }
    }

    return ok({
      imported: summary.created.length,
      skipped: summary.skipped.length,
      problems: summary.created,
      errors: summary.skipped,
    });
  },
};
