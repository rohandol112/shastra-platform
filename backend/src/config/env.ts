import dotenv from 'dotenv';

// Load .env BEFORE anything else reads process.env. Every module must import
// env from here instead of touching process.env directly, so import order
// can never produce half-configured services.
dotenv.config();

function requireInProduction(name: string, fallback: string): string {
  const value = process.env[name];
  if (value) return value;
  if ((process.env.NODE_ENV || 'development') === 'production') {
    // Fail fast: booting with a guessable secret is worse than not booting.
    // eslint-disable-next-line no-console
    console.error(`FATAL: ${name} must be set in production`);
    process.exit(1);
  }
  return fallback;
}

/**
 * First entry of a possibly comma-separated URL list, without a trailing slash.
 * FRONTEND_URL is routinely set to the same multi-origin list as CORS_ORIGINS,
 * but it is interpolated as a single URL (`${appUrl}/oauth/callback`). Taking
 * the whole string produced the broken
 * "https://a.example,https://b.example/oauth/callback" post-login redirect.
 */
function firstUrl(value: string): string {
  return (value.split(',')[0] || '').trim().replace(/\/+$/, '');
}

function boundedFloat(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function boundedInt(value: string | undefined, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const parsed = Number.parseInt(value ?? String(fallback), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: (process.env.NODE_ENV || 'development') === 'production',
  port: parseInt(process.env.PORT || '3000', 10),
  logLevel: process.env.LOG_LEVEL || 'info',

  databaseUrl: process.env.DATABASE_URL || '',
  // No DB_SSL setting on purpose. This Postgres has TLS disabled server-side,
  // so the connection is opened without SSL in config/db.ts and knexfile.ts and
  // there is nothing to configure — DB_SSL and DB_SSL_REJECT_UNAUTHORIZED are
  // now ignored entirely, so neither can boot-loop the deploy again.
  // Connection pool. The default of 10 is far too small for exam traffic; see
  // the sizing note in config/db.ts.
  dbPoolMin: Math.max(1, parseInt(process.env.DB_POOL_MIN || '2', 10)),
  dbPoolMax: Math.max(2, parseInt(process.env.DB_POOL_MAX || '25', 10)),
  // How long a verified token's role/college is trusted before it is re-read
  // from the database. 0 disables caching (re-reads on every request).
  authCacheTtlMs: Math.max(0, parseInt(process.env.AUTH_CACHE_TTL_MS || '15000', 10)),

  jwtSecret: requireInProduction('JWT_SECRET', 'dev-only-secret'),
  jwtExpiresInSeconds: parseInt(process.env.JWT_EXPIRES_IN_SECONDS || `${60 * 60 * 24 * 7}`, 10),

  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),

  // Run results normally live in shared Redis so polling works across API
  // replicas. A single local development process can use the in-memory store
  // when Redis is not installed; production remains Redis-backed by default.
  runResultStore: process.env.RUN_RESULT_STORE?.toLowerCase() === 'redis'
    ? 'redis'
    : process.env.RUN_RESULT_STORE?.toLowerCase() === 'memory'
      ? 'memory'
      : (process.env.NODE_ENV || 'development') === 'production'
        ? 'redis'
        : 'memory',
  redisUrl: process.env.REDIS_URL || '',
  redisHost: process.env.REDIS_HOST || 'localhost',
  redisPort: parseInt(process.env.REDIS_PORT || '6379', 10),
  redisPassword: process.env.REDIS_PASSWORD || undefined,

  kafkaEnabled: process.env.KAFKA_ENABLED === 'true' && !!process.env.KAFKA_BROKERS,
  kafkaBrokers: (process.env.KAFKA_BROKERS || '')
    .split(',')
    .map((b) => b.trim())
    .filter(Boolean),

  rabbitmqEnabled: process.env.RABBITMQ_ENABLED !== 'false',
  rabbitmqUrl: process.env.RABBITMQ_URL || 'amqp://localhost',

  judge0Url: (process.env.JUDGE0_API_URL || 'http://localhost:2358').replace(/\/+$/, ''),
  judge0AuthToken: process.env.JUDGE0_AUTH_TOKEN || '',
  // A single HTTP call to Judge0 (submit or one status poll) — this is NOT
  // the total judging time, just one request's budget. 30s was too tight for
  // large stress-test inputs (multi-MB stdin): the very first slow call to
  // exceed it (ECONNABORTED) killed the WHOLE judging attempt instantly,
  // surfacing as a bare FAILED with no verdict.
  judge0TimeoutMs: parseInt(process.env.JUDGE0_TIMEOUT_MS || '60000', 10),
  judgeConcurrency: Math.max(1, parseInt(process.env.JUDGE_CONCURRENCY || '3', 10)),

  judge0MaxTimeSec: parseFloat(process.env.JUDGE0_MAX_TIME_SEC || '15'),
  judge0MaxMemoryKb: parseInt(process.env.JUDGE0_MAX_MEMORY_KB || '512000', 10),

  // Global cap on simultaneous in-flight Judge0 executions across THIS process
  // (runs + submission test cases share it). Keep it ~2-3× JUDGE0_WORKER_COUNT:
  // higher just piles work into Judge0's own queue and lengthens poll waits.
  judge0MaxInflight: Math.max(1, parseInt(process.env.JUDGE0_MAX_INFLIGHT || '12', 10)),

  // How many submissions ONE worker replica judges at a time. Keep
  // (WORKER_REPLICAS x this) near JUDGE0_MAX_INFLIGHT so the replicas together
  // cannot overrun Judge0's own worker pool.
  judgeWorkerPrefetch: Math.max(1, parseInt(process.env.JUDGE_WORKER_PREFETCH || '4', 10)),

  // Backpressure: max runs/submissions allowed to wait in the in-process queue
  // before the API sheds load (429 / "judge busy") instead of holding unbounded
  // memory. Sized so everything queued can realistically drain within the poll
  // window given Judge0's throughput.
  runMaxPending: Math.max(1, parseInt(process.env.RUN_MAX_PENDING || '3000', 10)),
  submitMaxPending: Math.max(1, parseInt(process.env.SUBMIT_MAX_PENDING || '10000', 10)),

  // Per-user throttles (in-memory; per instance)
  submissionsPerMinute: parseInt(process.env.SUBMISSIONS_PER_MINUTE || '10', 10),
  runsPerMinute: parseInt(process.env.RUNS_PER_MINUTE || '20', 10),

  // External problem-import API (LeetCode/Codeforces bridge — plug in when ready)
  problemImportApiUrl: (process.env.PROBLEM_IMPORT_API_URL || '').replace(/\/+$/, ''),
  problemImportApiKey: process.env.PROBLEM_IMPORT_API_KEY || '',

  // Plagiarism: structural-similarity % at/above which a pair is reported.
  plagiarismThreshold: parseInt(process.env.PLAGIARISM_THRESHOLD || '60', 10),

  // Gmail → Calendar sync
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  googleRedirectUri: process.env.GOOGLE_REDIRECT_URI || '',
  // The ONE app the OAuth flow belongs to and returns the browser to after the
  // backend exchanges the code. Several frontends share this API, but only this
  // one runs the Gmail sync, so this is a single URL — not the CORS list.
  // Set APP_URL explicitly; FRONTEND_URL is the legacy fallback and is defended
  // against being a comma-separated list.
  appUrl: firstUrl(process.env.APP_URL || process.env.FRONTEND_URL || 'http://localhost:5173'),
  googleConfigured: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI),
  groqApiKey: process.env.GROQ_API_KEY || '',
  gmailSyncIntervalMinutes: parseInt(process.env.GMAIL_SYNC_INTERVAL_MINUTES || '15', 10),
  // Hard cap on messages pulled per scan. Every message fetched is stored, so
  // this is the real bound on both Gmail quota and table growth.
  gmailMaxResultsPerScan: parseInt(process.env.GMAIL_MAX_RESULTS_PER_SCAN || '200', 10),
  // How far back a scan reaches. Combined with the cap above, this is what keeps
  // "scan everything" from meaning "download the entire mailbox".
  gmailScanDays: parseInt(process.env.GMAIL_SCAN_DAYS || '14', 10),
  // true  → pull every message in the window and let the pre-filter classify it.
  // false → ask Gmail to pre-narrow to interview/recruiting keywords, which is
  //         cheaper but silently misses anything phrased unusually.
  gmailScanAllMail: process.env.GMAIL_SCAN_ALL_MAIL !== 'false',
  // Include Spam and Trash. Gmail search excludes both by default, and genuine
  // recruiter mail from unknown senders does land in Spam.
  gmailIncludeSpam: process.env.GMAIL_INCLUDE_SPAM !== 'false',

  // Timezone used to read the naive date/times in emails ("6:00 PM" carries no
  // offset). Reading those as UTC shifts an IST user's 6 PM interview to 11:30 PM.
  // Minimum gap between MANUAL /sync calls per user. The cron bypasses this.
  // 0 disables the throttle.
  syncMinIntervalSeconds: Math.max(0, parseInt(process.env.SYNC_MIN_INTERVAL_SECONDS || '60', 10)),

  eventTimeZone: process.env.EVENT_TIMEZONE || 'Asia/Kolkata',
  // Reading of ambiguous numeric dates like 03-04-2026. true = D-M-Y (most of
  // the world), false = M-D-Y (US). Unambiguous dates ignore this.
  dateOrderDayFirst: process.env.DATE_ORDER_DAY_FIRST !== 'false',
  // Skip the LLM when the deterministic parser is confident — pure token saving.
  fastParserEnabled: process.env.FAST_PARSER_ENABLED !== 'false',
  // "Select your slot" mail has no fixed time, so we nag instead: a repeating
  // reminder every N hours until the deadline.
  actionReminderIntervalHours: Math.max(1, parseInt(process.env.ACTION_REMINDER_INTERVAL_HOURS || '2', 10)),
  // Safety cap on those repeats, so a far-off deadline can't create hundreds.
  // Google rejects sub-daily recurrence, so the nudge is a DAILY event carrying
  // up to 5 popups spaced this far apart. Anchored late in the day so those
  // reminders (which fire BEFORE the event) spread across working hours.
  actionReminderAnchorHour: Math.min(23, Math.max(0, parseInt(process.env.ACTION_REMINDER_ANCHOR_HOUR || '20', 10))),
  // Cap on how many days the daily series may run.
  actionReminderMaxDays: Math.max(1, parseInt(process.env.ACTION_REMINDER_MAX_DAYS || '14', 10)),
  // How long to keep nagging when the email states no deadline at all.
  actionReminderDefaultDays: Math.max(1, parseInt(process.env.ACTION_REMINDER_DEFAULT_DAYS || '3', 10)),

  // S3-Compatible Object Storage (MinIO locally, Cloudflare R2 in production).
  //
  // Deliberately NOT requireInProduction: that calls process.exit(1), so a
  // single missing storage variable turns a degraded feature (image uploads
  // fail) into a total outage (the API refuses to boot and every contest,
  // submission and login goes down with it). Storage is not on the critical
  // path for running an exam, so it must not be able to take the API down.
  storageEndpoint: process.env.STORAGE_ENDPOINT || 'http://localhost:9000',
  storageRegion: process.env.STORAGE_REGION || 'us-east-1',
  storageAccessKeyId: process.env.STORAGE_ACCESS_KEY_ID || 'minioadmin',
  storageSecretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY || 'minioadmin',
  storageBucket: process.env.STORAGE_BUCKET || 'shastra-media',
  storageForcePathStyle: process.env.STORAGE_FORCE_PATH_STYLE !== 'false',
  // Logged at boot instead, so a misconfiguration is loud without being fatal.
  storageConfigured: Boolean(
    process.env.STORAGE_ENDPOINT && process.env.STORAGE_ACCESS_KEY_ID && process.env.STORAGE_SECRET_ACCESS_KEY
  ),

  // ----- AI Assessment System & Gateway -----
  aiProvider: (process.env.AI_PROVIDER || 'qwen').toLowerCase(),
  // The generic profile variables are preferred by the provider factory;
  // QWEN_* and DEEPSEEK_* remain supported as backwards-compatible aliases.
  aiTransport: (process.env.AI_TRANSPORT || process.env.AI_PRIMARY_TRANSPORT || 'openai_compatible').toLowerCase(),
  aiThinkingEnabled: process.env.AI_THINKING_ENABLED !== 'false',
  aiReasoningEffort: process.env.AI_REASONING_EFFORT || 'medium',
  // Assistant and evaluator controls are intentionally separate. The
  // assistant benefits from moderate reasoning; prompt evaluation must stay
  // deterministic and cheap.
  aiAssistantTemperature: boundedFloat(process.env.AI_ASSISTANT_TEMPERATURE, 0.2, 0, 1),
  // Assessment chat never requests private reasoning. A future, explicitly
  // admin-scoped setting may opt a particular assessment into thinking, but a
  // process-wide environment flag must not enable it for candidates.
  aiAssistantThinkingEnabled: false,
  aiAssistantReasoningEffort: 'none',
  // The assistant keeps accounting data for audit, but does not turn a small
  // problem/session budget into a hard stop unless explicitly enabled.
  aiAssistantHardBudget: process.env.AI_ASSISTANT_HARD_BUDGET === 'true',
  // Persist the full conversation; only the newest messages that fit this
  // model-context window are sent to the provider on a given turn.
  aiAssistantHistoryMessages: boundedInt(process.env.AI_ASSISTANT_HISTORY_MESSAGES, 20, 2, 100),
  aiAssistantMaxHistoryTurns: boundedInt(process.env.AI_ASSISTANT_MAX_HISTORY_TURNS, 10, 1, 50),
  aiAssistantMaxHistoryTokens: boundedInt(process.env.AI_ASSISTANT_MAX_HISTORY_TOKENS, 5_000, 256, 50_000),
  aiAssistantMaxUserMessageTokens: boundedInt(process.env.AI_ASSISTANT_MAX_USER_MESSAGE_TOKENS, 1_500, 64, 12_000),
  aiAssistantMaxCodeTokens: boundedInt(process.env.AI_ASSISTANT_MAX_CODE_TOKENS, 7_000, 256, 20_000),
  aiAssistantMaxReferenceTokens: boundedInt(process.env.AI_ASSISTANT_MAX_REFERENCE_TOKENS, 8_000, 512, 50_000),
  aiAssistantMaxAdminPolicyTokens: boundedInt(process.env.AI_ASSISTANT_MAX_ADMIN_POLICY_TOKENS, 1_000, 128, 8_000),
  aiAssistantContextTokenLimit: boundedInt(process.env.AI_ASSISTANT_CONTEXT_TOKEN_LIMIT, 24_000, 4_096, 120_000),
  aiEvaluatorTemperature: boundedFloat(process.env.AI_EVALUATOR_TEMPERATURE, 0, 0, 1),
  aiEvaluatorSeed: boundedInt(process.env.AI_EVALUATOR_SEED, 42, 0),
  aiGeminiThinkingBudget: Math.max(0, parseInt(process.env.AI_GEMINI_THINKING_BUDGET || '1024', 10)),
  aiStreamIncludeUsage: process.env.AI_STREAM_INCLUDE_USAGE === 'true',
  aiFailoverThreshold: Math.max(1, parseInt(process.env.AI_FAILOVER_THRESHOLD || '5', 10)),
  qwenApiUrl: (process.env.QWEN_API_URL || 'http://localhost:8000/v1').replace(/\/+$/, ''),
  qwenApiKey: process.env.QWEN_API_KEY || '',
  qwenModelName: process.env.QWEN_MODEL_NAME || 'qwen-30b',

  deepseekApiUrl: (process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
  deepseekApiKey: process.env.DEEPSEEK_API_KEY || '',
  deepseekModelName: process.env.DEEPSEEK_MODEL_NAME || 'deepseek-chat',

  // Concurrency cap on in-flight requests to Qwen (protects ~80 TPS model server under 300 students)
  aiConcurrency: Math.max(1, parseInt(process.env.AI_CONCURRENCY || '10', 10)),
  aiRequestTimeoutMs: boundedInt(process.env.AI_REQUEST_TIMEOUT_MS, 60000, 1000, 300000),
  aiDefaultTokenBudget: boundedInt(process.env.AI_DEFAULT_TOKEN_BUDGET, 5000, 64),
  aiMaxOutputTokens: boundedInt(
    process.env.AI_MAX_OUTPUT_TOKENS || process.env.AI_DEFAULT_MAX_OUTPUT_TOKENS,
    1024,
    64,
    32768,
  ),
  // Compatibility alias for existing call sites and deployments.
  aiDefaultMaxOutputTokens: boundedInt(
    process.env.AI_MAX_OUTPUT_TOKENS || process.env.AI_DEFAULT_MAX_OUTPUT_TOKENS,
    1024,
    64,
    32768,
  ),
  aiConfigVersion: process.env.AI_CONFIG_VERSION || 'ai-v1',
  aiMaxMessageChars: Math.max(1000, parseInt(process.env.AI_MAX_MESSAGE_CHARS || '4000', 10)),
  promptTestRunLimit: boundedInt(process.env.PROMPT_TEST_RUN_LIMIT, 20, 1, 100),
  promptEvaluationCooldownMs: boundedInt(process.env.PROMPT_EVALUATION_COOLDOWN_MS, 5000, 0, 300000),
  promptEvaluationQueueCapacity: boundedInt(process.env.PROMPT_EVALUATION_QUEUE_CAPACITY, 200, 1, 10000),
  promptAdmissionLeaseMs: boundedInt(process.env.PROMPT_ADMISSION_LEASE_MS, 15 * 60 * 1000, 30_000, 24 * 60 * 60 * 1000),
  promptJobMaxCases: boundedInt(process.env.PROMPT_JOB_MAX_CASES, 200, 1, 1000),
  promptJobMaxProviderCalls: boundedInt(process.env.PROMPT_JOB_MAX_PROVIDER_CALLS, 200, 1, 2000),
  promptJobMaxOutputChars: boundedInt(process.env.PROMPT_JOB_MAX_OUTPUT_CHARS, 16000, 256, 100000),
  promptJobTimeoutMs: boundedInt(process.env.PROMPT_JOB_TIMEOUT_MS, 5 * 60 * 1000, 1000, 30 * 60 * 1000),
  promptJobMaxOutputTokens: boundedInt(process.env.PROMPT_JOB_MAX_OUTPUT_TOKENS, 2048, 64, 32768),
  promptMaxLength: Math.max(32, parseInt(process.env.PROMPT_MAX_LENGTH || '8000', 10)),
  // Bump when evaluator semantics change so old cached prompt executions are
  // not reused with a different comparison policy.
  promptConfigVersion: process.env.PROMPT_CONFIG_VERSION || 'prompt-v2-json-normalization',
  promptEvaluatorVersion: process.env.PROMPT_EVALUATOR_VERSION || 'v1',
  promptJobMaxAttempts: Math.max(1, parseInt(process.env.PROMPT_JOB_MAX_ATTEMPTS || '3', 10)),
  assessmentWorkerEnabled: process.env.ASSESSMENT_WORKER_ENABLED !== 'false',
  assessmentWorkerPollMs: Math.max(250, parseInt(process.env.ASSESSMENT_WORKER_POLL_MS || '1000', 10)),
};
