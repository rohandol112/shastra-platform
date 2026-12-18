import { randomUUID } from 'crypto';
import type { z } from 'zod';
import problemRepo from '../repositories/problemRepository';
import portalProblemRepo from '../repositories/portalProblemRepository';
import { errorCodes, errorMessages } from '../constants/messages';
import { parseInput } from '../validations/authMappers';
import {
  listProblemsQuerySchema,
  createProblemSchema,
  updateProblemSchema,
  createTestCaseSchema,
  updateTestCaseSchema,
  bulkTestCasesSchema,
  generateTestCasesSchema,
  generateFromSolutionSchema,
  previewInputSpecSchema,
} from '../validations/problemValidation';
import { fail, ok, type ServiceResult } from '../types/serviceResult';
import { logger } from '../utils/logger';
import { judge0Service, buildRunPayload, computeLimits, truncateOutput } from './external/judge0Service';
import { redisService } from './external/redisService';
import { generateInputFromSpec, type SpecField } from '../utils/inputSpec';
import { canManageCollegeResource } from '../utils/authorization';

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

type GenerateTestCasesInput = z.infer<typeof generateTestCasesSchema>;

function canManageProblem(user: any, problem: any): boolean {
  return canManageCollegeResource(user, problem?.collegeId);
}

function forbidden(): ServiceResult<unknown> {
  return fail(errorCodes.forbidden, errorMessages[errorCodes.forbidden]);
}

// Judge0 status id 3 = "Accepted" — i.e. the program compiled, ran to
// completion, exited 0, and stayed within the (generous) limits. We accept a
// generator/solution run ONLY when it reaches this state. A partial run that
// TLE'd or crashed after printing something must be rejected: storing its
// truncated stdout as a test case's expected output would silently poison the
// problem's judging (correct student code judged WRONG against garbage).
const JUDGE0_ACCEPTED = 3;

/**
 * Runs generator + reference-solution `count` times through Judge0 and
 * writes the resulting test cases. Never throws — every failure path stores
 * a FAILED result in Redis so the client's poll resolves instead of hanging.
 * Aborts on the FIRST failing case (rather than silently skipping it) since a
 * broken generator or solution usually fails identically on every seed. A
 * case is only accepted when BOTH programs finish with status ACCEPTED — no
 * partial/timed-out/crashed output ever becomes an expected output.
 */
async function runTestCaseGeneratorJob(
  jobId: string,
  userId: string,
  problemId: string,
  data: GenerateTestCasesInput
): Promise<void> {
  const store = (result: unknown) =>
    redisService.setRunResult(jobId, { userId, status: 'DONE', result, createdAt: Date.now() }, 1800);
  const storeProgress = (done: number) =>
    redisService.setRunResult(
      jobId,
      { userId, status: 'PENDING', result: null, createdAt: Date.now(), progress: { done, total: data.count } },
      1800
    );

  try {
    const generatorLangId = judge0Service.getLanguageId(data.generatorLanguage)!;
    const solutionLangId = judge0Service.getLanguageId(data.solutionLanguage)!;
    // Generator/solution runs aren't bound to the problem's own (often tight)
    // limits — those are for judging student submissions. Give them real
    // headroom to actually finish; still capped by the platform-wide ceiling.
    const limits = computeLimits('cpp', 5000, 262_144);

    const generated: { input: string; expectedOutput: string }[] = [];
    for (let i = 0; i < data.count; i++) {
      await storeProgress(i);

      // Vary the seed every iteration so the generator produces different
      // random input each run (it's expected to seed its own RNG from stdin).
      const seed = Date.now() + i * 104_729;
      const genRun = await judge0Service.executeAndWait(
        buildRunPayload({ code: data.generatorCode, languageId: generatorLangId, stdin: String(seed), limits })
      );
      if (genRun.status.id !== JUDGE0_ACCEPTED) {
        const detail = truncateOutput(genRun.compile_output || genRun.stderr);
        await store({
          status: 'FAILED',
          error: `Generator did not run cleanly on case ${i + 1} (seed ${seed}): ${genRun.status.description}.${
            detail ? `\n${detail}` : ''
          }`,
        });
        return;
      }
      if (!genRun.stdout || !genRun.stdout.trim()) {
        await store({
          status: 'FAILED',
          error: `Generator produced no output on case ${i + 1} (seed ${seed}). It must print one test input to stdout.`,
        });
        return;
      }
      const testInput = genRun.stdout;

      const solRun = await judge0Service.executeAndWait(
        buildRunPayload({ code: data.solutionCode, languageId: solutionLangId, stdin: testInput, limits })
      );
      if (solRun.status.id !== JUDGE0_ACCEPTED) {
        const detail = truncateOutput(solRun.compile_output || solRun.stderr);
        await store({
          status: 'FAILED',
          error: `Reference solution did not run cleanly on case ${i + 1}: ${solRun.status.description}. ${
            solRun.status.id === 5
              ? 'It exceeded the 5s limit on a generated input — cap the generator size or speed up the solution.'
              : ''
          }${detail ? `\n${detail}` : ''}`,
        });
        return;
      }
      if (!solRun.stdout) {
        await store({
          status: 'FAILED',
          error: `Reference solution produced no output on case ${i + 1}. It must print the correct answer for the generated input.`,
        });
        return;
      }

      generated.push({ input: testInput, expectedOutput: solRun.stdout });
    }

    const existingCount = await problemRepo.countTestCases(problemId);
    const created = await problemRepo.createManyTestCases(
      generated.map((g, i) => ({
        problemId,
        input: g.input,
        expectedOutput: g.expectedOutput,
        isHidden: data.isHidden,
        points: data.points,
        orderIndex: existingCount + i,
      }))
    );

    await store({ status: 'COMPLETED', created: created.length, testCases: created });
  } catch (err) {
    logger.error(
      { jobId, err: err instanceof Error ? err.message : String(err) },
      'test case generation failed'
    );
    await store({
      status: 'FAILED',
      error: 'Generation failed — the execution service may be unavailable. Please try again.',
    });
  }
}

interface SolutionSpecJob {
  solutionCode: string;
  solutionLanguage: string;
  spec: { fields: SpecField[] };
  count: number;
  isHidden: boolean;
  points: number;
}

/**
 * Solution-only generation: synthesize inputs from a declarative spec
 * (utils/inputSpec) in-process, run the reference solution on each to get the
 * expected output, and store the pairs. Like the generator-code path, a case is
 * only accepted when the solution finishes with status ACCEPTED — no
 * partial/timed-out/crashed output ever becomes an expected output. Never
 * throws; every failure is stored so the client's poll resolves.
 */
async function runSolutionSpecJob(
  jobId: string,
  userId: string,
  problemId: string,
  data: SolutionSpecJob
): Promise<void> {
  const store = (result: unknown) =>
    redisService.setRunResult(jobId, { userId, status: 'DONE', result, createdAt: Date.now() }, 1800);
  const storeProgress = (done: number) =>
    redisService.setRunResult(
      jobId,
      { userId, status: 'PENDING', result: null, createdAt: Date.now(), progress: { done, total: data.count } },
      1800
    );

  try {
    const solutionLangId = judge0Service.getLanguageId(data.solutionLanguage)!;
    const limits = computeLimits('cpp', 5000, 262_144);

    const generated: { input: string; expectedOutput: string }[] = [];
    for (let i = 0; i < data.count; i++) {
      await storeProgress(i);

      let testInput: string;
      try {
        testInput = generateInputFromSpec(data.spec.fields);
      } catch (specErr) {
        // A bad spec fails identically every iteration — stop immediately.
        await store({
          status: 'FAILED',
          error: `Input spec error: ${specErr instanceof Error ? specErr.message : String(specErr)}`,
        });
        return;
      }

      const solRun = await judge0Service.executeAndWait(
        buildRunPayload({ code: data.solutionCode, languageId: solutionLangId, stdin: testInput, limits })
      );
      if (solRun.status.id !== JUDGE0_ACCEPTED) {
        const detail = truncateOutput(solRun.compile_output || solRun.stderr);
        await store({
          status: 'FAILED',
          error: `Reference solution did not run cleanly on case ${i + 1}: ${solRun.status.description}.${
            solRun.status.id === 5
              ? ' It exceeded the 5s limit on a generated input — lower the max sizes in your input spec or speed up the solution.'
              : ''
          }${detail ? `\n${detail}` : ''}`,
        });
        return;
      }
      if (!solRun.stdout) {
        await store({
          status: 'FAILED',
          error: `Reference solution produced no output on case ${i + 1}. Check that it reads the input format described by your spec.`,
        });
        return;
      }

      generated.push({ input: testInput, expectedOutput: solRun.stdout });
    }

    const existingCount = await problemRepo.countTestCases(problemId);
    const created = await problemRepo.createManyTestCases(
      generated.map((g, i) => ({
        problemId,
        input: g.input,
        expectedOutput: g.expectedOutput,
        isHidden: data.isHidden,
        points: data.points,
        orderIndex: existingCount + i,
      }))
    );

    await store({ status: 'COMPLETED', created: created.length, testCases: created });
  } catch (err) {
    logger.error(
      { jobId, err: err instanceof Error ? err.message : String(err) },
      'solution-spec test case generation failed'
    );
    await store({
      status: 'FAILED',
      error: 'Generation failed — the execution service may be unavailable. Please try again.',
    });
  }
}

// Explicit column mapping: only known columns reach the INSERT, and jsonb
// columns are stringified (node-pg turns raw JS arrays into Postgres array
// literals, which breaks jsonb).
function toProblemRow(data: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  const passthrough = [
    'title',
    'slug',
    'statement',
    'difficulty',
    'inputFormat',
    'outputFormat',
    'constraints',
    'hints',
    'solutionApproach',
    'timeLimit',
    'memoryLimit',
    'questionTimeLimitMinutes',
    'sourceLimit',
    'isPublic',
    'type',
    'aiSubtype',
    'aiEnabled',
    'aiTokenBudget',
    'aiSystemPrompt',
    'aiAllowedFullCode',
    'createdBy',
    'collegeId',
  ];
  for (const key of passthrough) {
    if (data[key] !== undefined) row[key] = data[key];
  }
  if (data.tags !== undefined) row.tags = data.tags; // text[] — pg handles JS arrays
  if (data.examples !== undefined) row.examples = JSON.stringify(data.examples ?? []);
  if (data.starterCode !== undefined) row.starterCode = JSON.stringify(data.starterCode ?? null);
  return row;
}

export const problemService = {
  // ----- Admin -----

  async listAdmin(input: unknown, user: any): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(listProblemsQuerySchema, input);
    if (!parsed.ok) return parsed.result;
    const data = await problemRepo.findMany(parsed.data, user);
    return ok(data);
  },

  async getAdmin(id: string, includeTestCases = false, user?: any): Promise<ServiceResult<unknown>> {
    const data = await problemRepo.findById(id, { includeTestCases });
    if (!data) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, data)) return forbidden();
    return ok(data);
  },

  async createAdmin(input: unknown, user: any): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(createProblemSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const slug = data.slug || slugify(data.title);
    if (await problemRepo.slugExists(slug)) {
      return fail(errorCodes.slugExists, errorMessages[errorCodes.slugExists]);
    }

    const created = await problemRepo.create(toProblemRow({ ...data, slug, createdBy: user.id, collegeId: user.collegeId || null }));
    return ok(created);
  },

  async updateAdmin(id: string, input: unknown, user?: any): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(updateProblemSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const existing = await problemRepo.findById(id);
    if (!existing) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, existing)) return forbidden();

    if (data.slug && data.slug !== existing.slug && (await problemRepo.slugExists(data.slug, id))) {
      return fail(errorCodes.slugExists, errorMessages[errorCodes.slugExists]);
    }

    const row = toProblemRow(data);
    if (Object.keys(row).length === 0) return ok(existing);
    row.updatedAt = new Date();

    const updated = await problemRepo.update(id, row);
    return ok(updated);
  },

  async deleteAdmin(id: string, user?: any): Promise<ServiceResult<unknown>> {
    const existing = await problemRepo.findById(id);
    if (!existing) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, existing)) return forbidden();

    if (await problemRepo.isUsedInContest(id)) {
      return fail(errorCodes.problemInUse, errorMessages[errorCodes.problemInUse]);
    }

    await problemRepo.deleteById(id);
    return ok({ deleted: true });
  },

  // ----- Test cases (admin) -----

  async addTestCase(problemId: string, input: unknown, user?: any): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(createTestCaseSchema, input);
    if (!parsed.ok) return parsed.result;

    const problem = await problemRepo.findById(problemId);
    if (!problem) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, problem)) return forbidden();

    const orderIndex = parsed.data.orderIndex || (await problemRepo.countTestCases(problemId));
    const created = await problemRepo.createTestCase({ ...parsed.data, orderIndex, problemId });
    return ok(created);
  },

  async addTestCasesBulk(problemId: string, input: unknown, user?: any): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(bulkTestCasesSchema, input);
    if (!parsed.ok) return parsed.result;

    const problem = await problemRepo.findById(problemId);
    if (!problem) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, problem)) return forbidden();

    const existingCount = await problemRepo.countTestCases(problemId);
    const created = await problemRepo.createManyTestCases(
      parsed.data.testCases.map((tc, index) => ({
        ...tc,
        orderIndex: tc.orderIndex || existingCount + index,
        problemId,
      }))
    );
    return ok({ created: created.length, testCases: created });
  },

  async getTestCases(problemId: string, user?: any): Promise<ServiceResult<unknown>> {
    const problem = await problemRepo.findById(problemId);
    if (!problem) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, problem)) return forbidden();
    const testCases = await problemRepo.getTestCases(problemId, true);
    return ok({ testCases });
  },

  async updateTestCase(testCaseId: string, input: unknown, user?: any): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(updateTestCaseSchema, input);
    if (!parsed.ok) return parsed.result;

    const existing = await problemRepo.findTestCaseById(testCaseId);
    if (!existing) return fail(errorCodes.testCaseNotFound, errorMessages[errorCodes.testCaseNotFound]);
    const problem = await problemRepo.findById(existing.problemId);
    if (!problem) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, problem)) return forbidden();

    const updated = await problemRepo.updateTestCase(testCaseId, parsed.data);
    return ok(updated);
  },

  async deleteTestCase(testCaseId: string, user?: any): Promise<ServiceResult<unknown>> {
    const existing = await problemRepo.findTestCaseById(testCaseId);
    if (!existing) return fail(errorCodes.testCaseNotFound, errorMessages[errorCodes.testCaseNotFound]);
    const problem = await problemRepo.findById(existing.problemId);
    if (!problem) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, problem)) return forbidden();

    await problemRepo.deleteTestCase(testCaseId);
    return ok({ deleted: true });
  },

  // ----- Stress-test generator (admin: ADMIN / COLLEGE_ADMIN / TEACHER) -----
  //
  // Staff supply a "generator" program (prints one random valid input per
  // run) and a "reference solution" (computes the correct output for any
  // input). We run both through Judge0 `count` times and store the resulting
  // pairs as test cases. This can take a while (2 Judge0 round-trips per
  // case), so it follows the same async job pattern as Run/Submit — the POST
  // returns instantly and the client polls for the result.

  async generateTestCases(problemId: string, userId: string, input: unknown, user?: any): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(generateTestCasesSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const problem = await problemRepo.findById(problemId);
    if (!problem) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, problem)) return forbidden();

    if (!judge0Service.getLanguageId(data.generatorLanguage) || !judge0Service.getLanguageId(data.solutionLanguage)) {
      return fail(errorCodes.unsupportedLanguage, errorMessages[errorCodes.unsupportedLanguage]);
    }

    const jobId = randomUUID();
    try {
      await redisService.setnxRunResult(
        jobId,
        { userId, status: 'PENDING', result: null, createdAt: Date.now() },
        1800
      );
    } catch {
      return fail(errorCodes.internalError, 'Failed to queue test case generation. Please try again.');
    }

    void runTestCaseGeneratorJob(jobId, userId, problemId, data);
    return ok({ jobId, status: 'PENDING' });
  },

  // Solution-only: staff paste ONLY a reference solution and describe the input
  // shape via a declarative spec. We synthesize inputs from the spec (no
  // generator program), run the solution, and store the pairs. Same async job
  // pattern — POST returns a jobId, client polls getGenerateJobResult.
  async generateTestCasesFromSolution(
    problemId: string,
    userId: string,
    input: unknown,
    user?: any
  ): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(generateFromSolutionSchema, input);
    if (!parsed.ok) return parsed.result;
    const data = parsed.data;

    const problem = await problemRepo.findById(problemId);
    if (!problem) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, problem)) return forbidden();

    if (!judge0Service.getLanguageId(data.solutionLanguage)) {
      return fail(errorCodes.unsupportedLanguage, errorMessages[errorCodes.unsupportedLanguage]);
    }

    // Fail fast on an obviously-broken spec before queueing anything.
    try {
      generateInputFromSpec(data.spec.fields as SpecField[]);
    } catch (specErr) {
      return fail(
        errorCodes.validationError,
        `Input spec error: ${specErr instanceof Error ? specErr.message : String(specErr)}`
      );
    }

    const jobId = randomUUID();
    try {
      await redisService.setnxRunResult(
        jobId,
        { userId, status: 'PENDING', result: null, createdAt: Date.now() },
        1800
      );
    } catch {
      return fail(errorCodes.internalError, 'Failed to queue test case generation. Please try again.');
    }

    void runSolutionSpecJob(jobId, userId, problemId, {
      solutionCode: data.solutionCode,
      solutionLanguage: data.solutionLanguage,
      spec: { fields: data.spec.fields as SpecField[] },
      count: data.count,
      isHidden: data.isHidden,
      points: data.points,
    });
    return ok({ jobId, status: 'PENDING' });
  },

  /** Synchronously generate ONE sample input from a spec, so staff can eyeball
   *  the format before running a full generation. No Judge0, no problem needed. */
  async previewInputSpec(input: unknown): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(previewInputSpecSchema, input);
    if (!parsed.ok) return parsed.result;
    try {
      const sample = generateInputFromSpec(parsed.data.spec.fields as SpecField[]);
      // Cap what we ship back purely for display.
      const preview = sample.length > 8_192 ? `${sample.slice(0, 8_192)}\n… [truncated for preview]` : sample;
      return ok({ input: preview, bytes: sample.length });
    } catch (specErr) {
      return fail(
        errorCodes.validationError,
        `Input spec error: ${specErr instanceof Error ? specErr.message : String(specErr)}`
      );
    }
  },

  /** Poll endpoint for an in-progress generation job. */
  async getGenerateJobResult(jobId: string, userId: string): Promise<ServiceResult<unknown>> {
    const record = await redisService.getRunResult(jobId);
    if (!record || record.userId !== userId) {
      return fail(errorCodes.notFound, 'Generation job not found or expired.');
    }
    if (record.status === 'PENDING') {
      return ok({ jobId, status: 'PENDING', progress: record.progress ?? null });
    }
    return ok(record.result);
  },

  // ----- Test case ZIP export (admin) -----

  async exportTestCasesZip(problemId: string, user?: any): Promise<ServiceResult<Buffer>> {
    const problem = await problemRepo.findById(problemId);
    if (!problem) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    if (!canManageProblem(user, problem)) return forbidden() as ServiceResult<Buffer>;

    const testCases = await problemRepo.getTestCases(problemId, true);
    const AdmZip = (await import('adm-zip')).default;
    const zip = new AdmZip();
    const manifest: { file: string; isHidden: boolean; points: number }[] = [];
    testCases.forEach((tc: { input: string; expectedOutput: string; isHidden: boolean; points: number }, i: number) => {
      const n = i + 1;
      zip.addFile(`testcases/${n}.in`, Buffer.from(tc.input, 'utf8'));
      zip.addFile(`testcases/${n}.out`, Buffer.from(tc.expectedOutput, 'utf8'));
      manifest.push({ file: String(n), isHidden: tc.isHidden !== false, points: tc.points ?? 10 });
    });
    zip.addFile('testcases/manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
    return ok(zip.toBuffer());
  },

  // ----- Portal -----

  async listPublic(input: unknown, user: any | null = null): Promise<ServiceResult<unknown>> {
    const parsed = parseInput(listProblemsQuerySchema, input);
    if (!parsed.ok) return parsed.result;

    const data = await portalProblemRepo.findPublicProblems(parsed.data, user);

    if (user && user.id) {
      const solvedIds = await portalProblemRepo.getUserSolvedProblemIds(user.id);
      const solvedSet = new Set(solvedIds);
      data.problems = data.problems.map((p: { id: string }) => ({ ...p, isSolved: solvedSet.has(p.id) }));
    }

    return ok(data);
  },

  async getPublicBySlug(
    slug: string,
    userId: string | null = null,
    userRole: string | null = null,
    userCollegeId: string | null = null,
  ): Promise<ServiceResult<unknown>> {
    const data = await portalProblemRepo.findPublicProblemBySlug(slug, userId, userRole, userCollegeId);
    if (!data) return fail(errorCodes.problemNotFound, errorMessages[errorCodes.problemNotFound]);
    return ok(data);
  },

  async getTags(): Promise<ServiceResult<unknown>> {
    const tags = await portalProblemRepo.getPopularTags();
    return ok({ tags });
  },

  async getSolved(userId: string): Promise<ServiceResult<unknown>> {
    const problemIds = await portalProblemRepo.getUserSolvedProblemIds(userId);
    return ok({ count: problemIds.length, problemIds });
  },

  // ----- Bulk ZIP upload (admin) -----

  async bulkUpload(userId: string, zipBuffer: Buffer, collegeId?: string | null): Promise<ServiceResult<unknown>> {
    try {
      const AdmZip = (await import('adm-zip')).default;
      const zip = new AdmZip(zipBuffer);
      const zipEntries = zip.getEntries();

      const metadataEntry = zipEntries.find((e) => e.entryName.toLowerCase() === 'metadata.json');
      const statementEntry = zipEntries.find((e) => e.entryName.toLowerCase() === 'statement.md');

      if (!metadataEntry || !statementEntry) {
        return fail(errorCodes.validationError, 'ZIP must contain metadata.json and statement.md');
      }

      let metadata: Record<string, unknown>;
      try {
        metadata = JSON.parse(metadataEntry.getData().toString('utf8'));
      } catch {
        return fail(errorCodes.validationError, 'metadata.json is not valid JSON');
      }
      const statement = statementEntry.getData().toString('utf8');

      if (!metadata.title && !metadata.slug) {
        return fail(errorCodes.validationError, 'metadata.json must include a title');
      }

      const baseSlug = String(metadata.slug || slugify(String(metadata.title)));
      let finalSlug = baseSlug;
      let counter = 1;
      while (await problemRepo.slugExists(finalSlug)) {
        finalSlug = `${baseSlug}-${counter}`;
        counter++;
      }

      // Metadata authors write limits in different units — normalize:
      // timeLimit ≤ 100 is seconds (→ ms); memoryLimit ≤ 16384 is MB (→ KB).
      // Everything is clamped to the same bounds the create API enforces.
      let timeLimit = typeof metadata.timeLimit === 'number' ? metadata.timeLimit : 1000;
      if (timeLimit > 0 && timeLimit <= 100) timeLimit = Math.round(timeLimit * 1000);
      timeLimit = Math.min(15_000, Math.max(100, Math.round(timeLimit)));

      let memoryLimit = typeof metadata.memoryLimit === 'number' ? metadata.memoryLimit : 262_144;
      if (memoryLimit > 0 && memoryLimit <= 16_384) memoryLimit = Math.round(memoryLimit * 1024);
      memoryLimit = Math.min(1_048_576, Math.max(16_384, Math.round(memoryLimit)));

      const createdProblem = await problemRepo.create(
        toProblemRow({
          title: metadata.title || 'Untitled Problem',
          slug: finalSlug,
          statement,
          difficulty: ['EASY', 'MEDIUM', 'HARD'].includes(String(metadata.difficulty))
            ? metadata.difficulty
            : 'MEDIUM',
          tags: Array.isArray(metadata.tags) ? metadata.tags.slice(0, 10) : [],
          timeLimit,
          memoryLimit,
          isPublic: metadata.isPublic === true,
          createdBy: userId,
          collegeId: collegeId || null,
        })
      );

      // Pair testcases/*.in with matching .out files.
      const inEntries = zipEntries
        .filter((e) => e.entryName.toLowerCase().startsWith('testcases/') && e.entryName.toLowerCase().endsWith('.in'))
        .sort((a, b) => a.entryName.localeCompare(b.entryName, undefined, { numeric: true }));

      const manifestEntry = zipEntries.find((e) => e.entryName.toLowerCase() === 'testcases/manifest.json');
      const flags = new Map<string, { isHidden?: unknown; points?: unknown }>();
      if (manifestEntry) {
        try {
          const parsedManifest = JSON.parse(manifestEntry.getData().toString('utf8'));
          if (Array.isArray(parsedManifest)) {
            for (const item of parsedManifest) {
              if (item && item.file !== undefined) flags.set(String(item.file), item);
            }
          }
        } catch {
          logger.warn({ problemId: createdProblem.id }, 'bulk upload: ignoring invalid testcases/manifest.json');
        }
      }

      let orderIndex = 0;
      for (const inEntry of inEntries) {
        const outEntryName = inEntry.entryName.replace(/\.in$/i, '.out');
        const outEntry = zipEntries.find((e) => e.entryName === outEntryName);
        if (outEntry) {
          const base = inEntry.entryName.slice('testcases/'.length).replace(/\.in$/i, '');
          const flag = flags.get(base);
          const points = typeof flag?.points === 'number' && flag.points >= 0 && flag.points <= 100 ? Math.round(flag.points) : 10;
          await problemRepo.createTestCase({
            problemId: createdProblem.id,
            input: inEntry.getData().toString('utf8'),
            expectedOutput: outEntry.getData().toString('utf8'),
            isHidden: flag?.isHidden !== false,
            points,
            orderIndex: orderIndex++,
          });
        }
      }

      return ok({ ...createdProblem, testCasesImported: orderIndex });
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Bulk upload failed');
      return fail(errorCodes.validationError, 'Failed to process ZIP file');
    }
  },
};
