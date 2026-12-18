import axios, { type AxiosInstance } from 'axios';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';

// Judge0 CE language ids. Must stay in sync with SUPPORTED_LANGUAGES in
// submissionValidation.ts.
export const JUDGE0_LANGUAGES: Record<string, number> = {
  c: 50,
  cpp: 54,
  java: 62,
  python: 71,
  javascript: 63,
  typescript: 74,
  go: 60,
  rust: 73,
  csharp: 51,
  kotlin: 78,
  swift: 83,
  ruby: 72,
  php: 68,
};

// Standard competitive-judge practice (Codeforces/CodeChef do the same):
// interpreted/VM languages get proportionally more time and memory so a
// problem authored against C++ limits stays solvable in Python or Java.
export const LANGUAGE_TIME_MULTIPLIERS: Record<string, number> = {
  c: 1.0,
  cpp: 1.0,
  rust: 1.0,
  go: 1.0,
  swift: 1.0,
  java: 2.0,
  csharp: 2.0,
  kotlin: 2.0,
  javascript: 3.0,
  typescript: 3.0,
  python: 3.0,
  ruby: 3.0,
  php: 3.0,
};

export const LANGUAGE_MEMORY_MULTIPLIERS: Record<string, number> = {
  java: 2.0,
  csharp: 2.0,
  kotlin: 2.0,
};

// Maps Judge0 status ids to OUR submission statuses (the frontend renders
// exactly these strings — COMPILE_ERROR, not COMPILATION_ERROR).
// NOTE: Judge0 CE has NO memory-limit status — memory kills come back as
// Runtime Error (SIGSEGV/SIGKILL/Other) or occasionally TLE. classifyResult()
// below repairs that using the measured memory, so never map status ids alone.
export const JUDGE0_STATUS: Record<number, string> = {
  1: 'QUEUED',
  2: 'RUNNING',
  3: 'ACCEPTED',
  4: 'WRONG_ANSWER',
  5: 'TIME_LIMIT_EXCEEDED',
  6: 'COMPILE_ERROR',
  7: 'RUNTIME_ERROR', // SIGSEGV
  8: 'RUNTIME_ERROR', // SIGXFSZ (output file too large)
  9: 'RUNTIME_ERROR', // SIGFPE
  10: 'RUNTIME_ERROR', // SIGABRT
  11: 'RUNTIME_ERROR', // NZEC
  12: 'RUNTIME_ERROR', // Other
  13: 'FAILED', // Internal Error
  14: 'FAILED', // Exec Format Error
};

const JUDGE0_SIGXFSZ = 8;

// Cap what we persist/return for program output. Judge0 already caps the
// files at max_file_size; this protects OUR database rows and API payloads
// from multi-megabyte blobs (the "stdout bomb" case).
export const OUTPUT_STORE_LIMIT_BYTES = 64 * 1024;

export function truncateOutput(value: string | null | undefined, limit = OUTPUT_STORE_LIMIT_BYTES): string | null {
  if (value === null || value === undefined) return null;
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n… [output truncated — ${value.length - limit} more bytes]`;
}

export interface Judge0Result {
  token?: string;
  status: { id: number; description: string };
  stdout: string | null;
  stderr: string | null;
  compile_output: string | null;
  message: string | null;
  time: string | null; // CPU seconds as string
  wall_time?: string | null;
  memory: number | null; // KB
}

export interface RunLimits {
  cpuTimeSec: number;
  wallTimeSec: number;
  memoryKb: number;
}

export class JudgeUnavailableError extends Error {
  constructor(message = 'Judge0 unavailable') {
    super(message);
    this.name = 'JudgeUnavailableError';
  }
}

// ---------------------------------------------------------------------------
// Global concurrency gate. Every Judge0 execution (a Run, or one test case of a
// Submission) acquires a slot first. This caps how many submit+poll loops hit
// Judge0 at once no matter how many students click Run simultaneously — a spike
// of 2000 parks on the semaphore instead of opening 2000 sockets to Judge0.
// The real throughput ceiling remains Judge0's own worker pool.
// ---------------------------------------------------------------------------
let inflight = 0;
const slotWaiters: Array<() => void> = [];

async function acquireJudgeSlot(): Promise<void> {
  if (inflight < env.judge0MaxInflight) {
    inflight += 1;
    return;
  }
  // Park until a releaser HANDS us its slot. It keeps `inflight` reserved on
  // our behalf (does not decrement), so we must NOT increment on wake —
  // otherwise a concurrent acquire could grab the same freed slot and we'd
  // over-subscribe past the cap.
  await new Promise<void>((resolve) => slotWaiters.push(resolve));
}

function releaseJudgeSlot(): void {
  const next = slotWaiters.shift();
  if (next) {
    // Transfer this slot directly to the next waiter — inflight stays the same.
    next();
  } else {
    inflight -= 1;
  }
}

/** How many executions are currently running or waiting for a Judge0 slot. */
export function judgeInflightDepth(): { active: number; waiting: number } {
  return { active: inflight, waiting: slotWaiters.length };
}

/**
 * Compute the effective limits for one run from the problem's configured
 * limits, applying the language multiplier and clamping to what the Judge0
 * server itself accepts (sending more than the server max gets the whole
 * submission rejected with a 422).
 */
export function computeLimits(language: string, baseTimeMs: number, baseMemoryKb: number): RunLimits {
  const lang = language.toLowerCase();
  const timeMult = LANGUAGE_TIME_MULTIPLIERS[lang] ?? 1.0;
  const memMult = LANGUAGE_MEMORY_MULTIPLIERS[lang] ?? 1.0;

  const cpuTimeSec = Math.min(env.judge0MaxTimeSec, Math.max(0.1, (baseTimeMs * timeMult) / 1000));
  // Wall clock covers I/O + interpreter startup; Judge0's server max is 20s.
  const wallTimeSec = Math.min(20, cpuTimeSec * 2 + 2);
  const memoryKb = Math.min(env.judge0MaxMemoryKb, Math.max(16_384, Math.round(baseMemoryKb * memMult)));

  return { cpuTimeSec, wallTimeSec, memoryKb };
}

/** Full Judge0 submission payload with every limit set explicitly. */
export function buildRunPayload(args: {
  code: string;
  languageId: number;
  stdin: string;
  limits: RunLimits;
}): Record<string, unknown> {
  return {
    source_code: args.code,
    language_id: args.languageId,
    stdin: args.stdin,
    cpu_time_limit: String(args.limits.cpuTimeSec.toFixed(1)),
    cpu_extra_time: '0.5',
    wall_time_limit: String(args.limits.wallTimeSec.toFixed(1)),
    memory_limit: args.limits.memoryKb,
    // 4096 KB is Judge0's default server-side maximum for max_file_size.
    // Anything bigger gets SIGXFSZ → runtime error, which is the correct
    // verdict for an output bomb.
    max_file_size: 4096,
  };
}

export interface ClassifiedResult {
  status: string;
  timeMs: number;
  memoryKb: number;
  stderr: string | null;
  hint: string | null; // human-readable reason when we reclassified
}

/**
 * Turn a raw Judge0 result into OUR verdict. This is where the
 * "MLE shows up as TLE / Runtime Error" bug is fixed: Judge0 cannot report
 * memory kills, so we compare the measured peak memory against the limit
 * ourselves and reclassify.
 */
export function classifyResult(run: Judge0Result, limits: RunLimits): ClassifiedResult {
  let status = JUDGE0_STATUS[run.status.id] || 'FAILED';
  const timeMs = Math.round((parseFloat(run.time ?? '0') || 0) * 1000);
  const memoryKb = run.memory ?? 0;
  let hint: string | null = null;

  const memoryExceeded = memoryKb >= limits.memoryKb;
  const timeExceeded = timeMs >= Math.floor(limits.cpuTimeSec * 1000);

  if (status !== 'ACCEPTED' && status !== 'COMPILE_ERROR' && status !== 'FAILED') {
    if (memoryExceeded) {
      // The kernel killed it for memory — regardless of whether Judge0 saw a
      // SIGSEGV, SIGKILL or a timeout while the process was thrashing.
      status = 'MEMORY_LIMIT_EXCEEDED';
      hint = `Used ${Math.round(memoryKb / 1024)} MB of the ${Math.round(limits.memoryKb / 1024)} MB allowed.`;
    } else if (status === 'RUNTIME_ERROR' && timeExceeded) {
      // Killed during cpu_extra_time — that's a time limit, not a crash.
      status = 'TIME_LIMIT_EXCEEDED';
      hint = `Exceeded the ${limits.cpuTimeSec.toFixed(1)}s CPU limit.`;
    } else if (run.status.id === JUDGE0_SIGXFSZ) {
      hint = 'Program printed more output than allowed (4 MB max).';
    }
  }

  return {
    status,
    timeMs,
    memoryKb,
    stderr: truncateOutput(run.stderr ?? run.message),
    hint,
  };
}

class Judge0Service {
  private http: AxiosInstance;

  constructor() {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (env.judge0Url.includes('rapidapi.com')) {
      headers['X-RapidAPI-Key'] = process.env.JUDGE0_RAPIDAPI_KEY || process.env.JUDGE0_API_KEY || '';
      headers['X-RapidAPI-Host'] = process.env.JUDGE0_API_HOST || 'judge0-ce.p.rapidapi.com';
    } else if (env.judge0AuthToken) {
      headers['X-Auth-Token'] = env.judge0AuthToken;
    }

    this.http = axios.create({
      baseURL: env.judge0Url,
      timeout: env.judge0TimeoutMs,
      headers,
    });
  }

  getLanguageId(language: string): number | null {
    return JUDGE0_LANGUAGES[language.toLowerCase()] ?? null;
  }

  /** @deprecated kept for callers that only need display limits */
  getLimits(language: string, baseTimeMs = 1000, baseMemoryKb = 262_144): { timeSec: string; memoryKb: number } {
    const limits = computeLimits(language, baseTimeMs, baseMemoryKb);
    return { timeSec: String(limits.cpuTimeSec), memoryKb: limits.memoryKb };
  }

  mapStatus(judge0StatusId: number): string {
    return JUDGE0_STATUS[judge0StatusId] || 'FAILED';
  }

  async submitCode(submission: Record<string, unknown>): Promise<{ token: string }> {
    try {
      const response = await this.http.post('/submissions', submission, {
        params: { base64_encoded: 'false', wait: 'false' },
      });
      return response.data;
    } catch (error) {
      logger.error(
        { err: axios.isAxiosError(error) ? error.response?.data ?? error.message : String(error) },
        'Judge0 submission failed'
      );
      throw new JudgeUnavailableError();
    }
  }

  async getSubmissionResult(token: string): Promise<Judge0Result> {
    try {
      const response = await this.http.get(`/submissions/${token}`, {
        params: { base64_encoded: 'false' },
      });
      return response.data;
    } catch (error) {
      logger.error(
        { err: axios.isAxiosError(error) ? error.response?.data ?? error.message : String(error) },
        'Judge0 result fetch failed'
      );
      throw new JudgeUnavailableError();
    }
  }

  async pollSubmissionResult(token: string, maxAttempts = 45, intervalMs = 1000): Promise<Judge0Result> {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const result = await this.getSubmissionResult(token);
      // Status 1 = In Queue, 2 = Processing
      if (result.status.id > 2) return result;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    throw new JudgeUnavailableError('Judge0 polling timeout');
  }

  /** Submit and wait for the terminal verdict of a single run. Passes through
   *  the global concurrency gate so the process never floods Judge0. */
  async executeAndWait(submission: Record<string, unknown>): Promise<Judge0Result> {
    await acquireJudgeSlot();
    try {
      const { token } = await this.submitCode(submission);
      return await this.pollSubmissionResult(token);
    } finally {
      releaseJudgeSlot();
    }
  }

  /**
   * Run one properly-limited execution and return the classified verdict.
   * The single entry point both the judge and the Run button should use.
   */
  async runWithLimits(args: {
    code: string;
    language: string;
    stdin: string;
    baseTimeMs: number;
    baseMemoryKb: number;
  }): Promise<{ raw: Judge0Result; classified: ClassifiedResult; limits: RunLimits }> {
    const languageId = this.getLanguageId(args.language);
    if (!languageId) throw new JudgeUnavailableError(`Unsupported language: ${args.language}`);

    const limits = computeLimits(args.language, args.baseTimeMs, args.baseMemoryKb);
    const raw = await this.executeAndWait(
      buildRunPayload({ code: args.code, languageId, stdin: args.stdin, limits })
    );
    return { raw, classified: classifyResult(raw, limits), limits };
  }
}

export const judge0Service = new Judge0Service();
