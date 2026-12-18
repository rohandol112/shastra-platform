# Unified assessment V1

This document describes the assessment surface implemented on `dev`. It keeps
the existing `contests`, `contest_sections`, `contest_section_attempts`,
`problems`, `testCases`, and Judge0 paths as the source of truth.

## Architecture

- `STANDARD` problems use the existing Judge0 submission pipeline.
- `AI_ASSISTED` problems use the `AI_ASSISTED_CODE` section and the same code
  editor/submission path. Qwen only assists; it never grades code.
- `PROMPT_ENGINEERING` problems use the existing `problems` and `testCases`
  tables. Qwen executes the candidate prompt and deterministic evaluators grade
  the output.
- `AssessmentAccessService` is the shared candidate boundary for contest,
  participation, section, problem association, attempt ownership, state, and
  expiry checks.
- Final prompt grading is a PostgreSQL-backed durable job queue. `FOR UPDATE
  SKIP LOCKED` permits multiple API/worker replicas without a new queue
  technology.

## Migrations

Apply with `npm run migrate:latest`:

1. `20260909000000_ai_assisted_coding.ts` — AI problem fields and chat history.
2. `20260909010000_prompt_engineering_engine.ts` — evaluator fields, prompt
   submissions, and execution history.
3. `20260909020000_unified_assessment_sections.ts` — new section kinds, AI
   section budgets, and per-section score breakdowns.
4. `20260909030000_assessment_hardening.ts` — assessment mode, heartbeats,
   section-attempt links, token reservations, durable jobs, and server drafts.

The migrations are additive and guarded for partially migrated databases. The
local development database was migrated successfully on 2026-09-09.

## Candidate APIs

All routes below require JWT authentication.

### Unified assessment

- `GET /api/portal/contests/:id/sections` — paper and section progress.
- `POST /api/portal/contests/:id/sections/:kind/start` — open or resume a
  frozen section attempt.
- `POST /api/portal/contests/attempts/:attemptId/answer` — save an MCQ answer.
- `POST /api/portal/contests/attempts/:attemptId/finish` — close and score a
  section.
- `POST /api/portal/contests/:id/finish` — complete the whole assessment.
- `GET /api/portal/assessment/drafts` and `PUT /api/portal/assessment/drafts` —
  authenticated, attempt-scoped code/prompt drafts.

`LEGACY` contests with no configured sections continue through the original
coding arena. `FLEXIBLE` allows section navigation in any order;
`SEQUENTIAL` gates each section on completion of the previous enabled section.
Section timers start on first open, are bounded by the contest end, survive
refresh, and are lazily auto-expired on the next paper/interaction request.

### AI-assisted coding

- `GET /api/portal/ai/session?problemId=...&contestId=...&attemptId=...`
- `POST /api/portal/ai/chat`
- `DELETE /api/portal/ai/session`

Chat responses are SSE streams. The server supplies safe problem context,
bounded recent history, and candidate code when provided; hidden test cases and
answer keys are never assembled into the AI context. Every request is
reservation-first and settles/refunds against the persisted session ledger.

### Prompt engineering

- `POST /api/portal/prompt/test` — executes visible cases only.
- `POST /api/portal/prompt/submit` — returns `202` and queues hidden grading.
- `GET /api/portal/prompt/jobs/:jobId` — status/progress/result.
- `GET /api/portal/prompt/submissions?problemId=...` — candidate history.

Supported deterministic evaluators are `EXACT_MATCH`,
`NORMALIZED_EXACT_MATCH`, `REGEX`, `JSON`, and `NUMERIC`. Test cases carry
weights through `points`; prompt scores are converted to the contest problem's
configured marks. Hidden case input, expected output, and model output are
redacted from candidate responses.

## Admin workflow

1. Create or edit a problem under `/admin/problems`.
2. Choose `Standard coding`, `AI-assisted coding`, or `Prompt engineering`.
   AI coding additionally chooses `Debugging` or `Feature development`, a
   token budget, optional starter code, optional system guidance, and whether
   full-code responses are allowed.
3. Add visible/hidden test cases and choose the deterministic evaluator and its
   JSON/pattern configuration.
4. Edit a contest and use the Unified assessment builder to enable sections,
   order them, set timers, attach compatible problems or aptitude/technical
   questions, set MCQ draw/shuffle options, and set the AI section budget.
5. Choose `Legacy / free flow`, `Flexible sections`, or `Sequential`, then save.

The builder reuses legacy contest problems when a coding section is first
enabled. Section marks are derived server-side from attached problem/question
weights; client-supplied totals are not trusted.

## Scoring and auditability

`contestParticipations.score` remains the non-MCQ bucket and `mcqScore` remains
the MCQ bucket. `sectionScores` stores the auditable per-section breakdown and
the display total is `score + mcqScore`, calculated once. Standard code points
come from accepted Judge0 submissions; AI and prompt section attempts own their
section marks; MCQ attempts own their marks. This prevents section attempts and
legacy score recomputation from double-counting the same work.

Admin reporting is available through:

- `GET /api/dashboard/contests/:id/analysis`
- `GET /api/dashboard/contests/:id/analysis/students`
- `GET /api/dashboard/contests/:id/results.csv`

Reports include section, topic, question/problem, served/answered, accuracy,
and per-student score breakdowns. The original coding export route remains for
legacy consumers.

## Provider configuration

Set these in the backend `.env` (never in the frontend environment):

```text
AI_PRIMARY_PROVIDER=qwen
AI_PRIMARY_TRANSPORT=openai_compatible
AI_PRIMARY_BASE_URL=http://localhost:8000/v1
AI_PRIMARY_API_KEY=
AI_PRIMARY_MODEL=qwen-30b
AI_PRIMARY_THINKING_FORMAT=qwen
AI_TRANSPORT=openai_compatible
AI_THINKING_ENABLED=true
AI_REASONING_EFFORT=medium
AI_GEMINI_THINKING_BUDGET=1024
AI_STREAM_INCLUDE_USAGE=false
AI_FAILOVER_THRESHOLD=5
AI_CONCURRENCY=10
AI_REQUEST_TIMEOUT_MS=60000
AI_DEFAULT_TOKEN_BUDGET=5000
AI_DEFAULT_MAX_OUTPUT_TOKENS=1024
AI_CONFIG_VERSION=ai-v1
```

`AI_PRIMARY_TRANSPORT` supports `openai_compatible` and native `gemini`.
Configure up to three ordered emergency profiles with
`AI_FALLBACK_1_*`, `AI_FALLBACK_2_*`, and `AI_FALLBACK_3_*` using the same
fields (`PROVIDER`, `TRANSPORT`, `BASE_URL`, `API_KEY`, `MODEL`). The gateway
advances only after repeated failures; it never randomly routes candidates.
Qwen uses `chat_template_kwargs` for thinking controls. Provider, model,
transport, config version, timing, usage, and failures are persisted or logged.
The older `QWEN_*` and `DEEPSEEK_*` variables remain valid aliases.

Prompt queue settings are `PROMPT_TEST_RUN_LIMIT`, `PROMPT_MAX_LENGTH`,
`PROMPT_CONFIG_VERSION`, `PROMPT_EVALUATOR_VERSION`,
`PROMPT_JOB_MAX_ATTEMPTS`, `ASSESSMENT_WORKER_ENABLED`, and
`ASSESSMENT_WORKER_POLL_MS`.

## Queue and load behavior

The AI gateway enforces bounded in-flight concurrency, a bounded queue,
per-user single-flight requests, 20 requests/minute/user, request timeouts,
stream-lifetime slot leases, and provider failure tracking. The checked-in load
test runs 25, 50, and 100 unique concurrent users against the deterministic
mock provider so application concurrency can be verified offline. It must not
be read as Qwen throughput; run a separate credentialed benchmark against the
college endpoint before raising `AI_CONCURRENCY`.

## Verification

From the backend repository:

```text
npm run typecheck
npx tsx --test tests/aiAssistedCoding.test.ts tests/aiTokenBudget.test.ts tests/aptitudeEngine.test.ts tests/assessmentDomain.test.ts tests/promptEvaluator.test.ts tests/promptEvaluatorSecurity.test.ts tests/unifiedAssessment.test.ts
npx tsx load-test/ai-gateway-load-test.ts
npm run migrate:latest
```

From the frontend repository:

```text
npx tsc --noEmit
npm run build
```

`npm run lint` was also attempted, but this checkout does not have an
`eslint` binary installed; Next additionally reports that the existing
`eslint` key in `next.config.mjs` is obsolete in Next 16. Typecheck and
production build pass.

## Local smoke test

From the Shastra repository root:

```text
cd backend
npm ci
npm run migrate:latest
npm start
```

Run the frontend separately from `Downloads/competitive-coding-platform` with
`npm run dev`, then create an AI-assisted problem at
`/admin/problems/new`, choose `Debugging` or `Feature development`, and add
it to an `AI-Assisted Coding` section from the contest editor. Open the running
contest as a candidate and use the AI panel. The browser receives only the
SSE response; provider keys stay in the backend process.
