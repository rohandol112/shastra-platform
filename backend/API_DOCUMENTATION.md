# Coding Platform — API Documentation

Single reference for the backend REST API. Base URL: `https://<your-api-domain>`

- All endpoints are prefixed with `/api`.
- **Dashboard** (`/api/dashboard/...`) = admin panel APIs (require `ADMIN` role unless noted).
- **Portal** (`/api/portal/...`) = end-user APIs.

## Authentication

Send a JWT in the `Authorization` header:

```
Authorization: Bearer <token>
```

Tokens come from the login/register/OAuth endpoints below. Configure lifetime with `JWT_EXPIRES_IN` (default `7d`).

## Response envelope

Every endpoint responds with:

```json
{ "success": true,  "message": "...", "data": { } }
{ "success": false, "message": "...", "errors": [ ] }
```

Common status codes: `400` validation, `401` unauthenticated, `403` forbidden, `404` not found, `429` rate limited, `503` judging unavailable.

## Rate limits

There is **no per-IP rate limiting** — campuses and offices share one NAT IP, so hundreds of students can use the platform from the same IP simultaneously. Limits are applied per account instead:

- Submissions: 10/min per user; code runs: 20/min per user
- Login/register: 30 attempts per account per 15 min (`AUTH_ATTEMPTS_PER_ACCOUNT_15MIN`) — brute-force protection that never affects other users on the same IP
- Optional per-IP guard for public deployments: set `RATE_LIMIT_PER_MINUTE` (disabled by default)

## Health

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Liveness (process up) |
| GET | `/health/ready` | Readiness (database reachable) |

---

# Portal (User) API

## Auth — JWT `/api/portal/auth/jwt`

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/register` | — | Register with username/email/password |
| POST | `/login` | — | Login with `identifier` (email/username/phone) + `password` |
| GET | `/profile` | ✅ | Current user profile |
| PUT | `/change-password` | ✅ | Change password |
| POST | `/forgot-password` | — | Send password-reset email |
| POST | `/reset-password` | — | Reset password with emailed token |

## Auth — Google `/api/portal/auth/google`

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/url` | — | Get Google OAuth consent URL |
| GET | `/callback` | — | OAuth redirect callback (`?code=`) |
| POST | `/token` | — | Login with a Google ID token |

## Auth — Phone `/api/portal/auth/phone`

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/send-otp` | — | Send OTP via SMS (Twilio) |
| POST | `/verify-otp` | — | Verify OTP, returns JWT |

## Problems `/api/portal/problems`

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/` | — | List public problems (filters: `difficulty`, `tags`, `search`, `page`, `limit`) |
| GET | `/tags` | — | Popular tags |
| GET | `/solved` | ✅ | Problems solved by current user |
| GET | `/:slug` | optional | Problem detail (public test cases only) |

## Contests `/api/portal/contests`

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/` | — | List public contests |
| GET | `/upcoming` | — | Upcoming contests |
| GET | `/running` | — | Currently running contests |
| GET | `/my` | ✅ | Contests the user registered for |
| GET | `/:slug` | optional | Contest detail |
| POST | `/:contestId/register` | ✅ | Register for a contest |
| DELETE | `/:contestId/register` | ✅ | Unregister |
| GET | `/:contestId/leaderboard` | — | Contest leaderboard |

## Submissions `/api/portal/submissions`

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/` | ✅ | Submit solution `{ problemId, language, code, contestId? }` → `201` with `{ id, status: "QUEUED" }` |
| POST | `/run` | ✅ | Run code without judging `{ language, code, stdin? }` → waits and returns stdout/stderr |
| GET | `/my` | ✅ | Current user's submissions (paginated, filterable) |
| GET | `/stats` | ✅ | Current user's submission statistics |
| GET | `/:submissionId` | optional | Submission detail (code visible to owner only) |

**Judging flow:** a submission is created with status `QUEUED`, judged asynchronously against the problem's test cases, then updated to `ACCEPTED` / `PARTIAL` / `WRONG_ANSWER` / `TIME_LIMIT_EXCEEDED` / `RUNTIME_ERROR` / `COMPILE_ERROR` / `FAILED` with `score` (0–100), `time` (ms), `memory` (KB) and per-test `testCaseResults`. Poll `GET /:submissionId` until `status` is no longer `QUEUED`/`RUNNING`.

**Supported languages:** `javascript`, `python`, `java`, `cpp`, `c`, `csharp`, `go`, `rust`, `typescript`, `kotlin`, `swift`, `ruby`, `php`.

## Users `/api/portal/users`

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/me` | ✅ | Current user profile |
| PUT | `/me` | ✅ | Update profile |
| GET | `/me/activity` | ✅ | Submission activity/heatmap data |
| GET | `/me/rank` | ✅ | Current user's global rank |
| GET | `/:username` | — | Public profile |

## Leaderboard `/api/portal/leaderboard`

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/` | — | Global leaderboard (paginated) |

## Editorials `/api/portal/editorials`

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/:problemId` | — | Published editorial for a problem |
| GET | `/:problemId/hints` | — | Hints list for a problem |
| GET | `/hints/:hintId/unlock` | ✅ | Unlock a hint (may cost points) |

---

# Dashboard (Admin) API

All dashboard endpoints require a JWT with `ADMIN` role (auth endpoints excluded).

## Auth `/api/dashboard/auth/jwt` and `/api/dashboard/auth/google`

Same shape as the portal auth endpoints (`/register`, `/login`, `/profile`, `/forgot-password`, `/reset-password`; Google: `/url`, `/callback`, `/token`).

## Problems `/api/dashboard/problems`

| Method | Path | Description |
|---|---|---|
| POST | `/` | Create problem |
| GET | `/` | List all problems (incl. private) |
| GET | `/:problemId` | Problem detail (incl. hidden test cases) |
| PUT | `/:problemId` | Update problem |
| DELETE | `/:problemId` | Delete problem |
| POST | `/:problemId/testcases` | Add test case |
| GET | `/:problemId/testcases` | List test cases |
| PUT | `/testcases/:testCaseId` | Update test case |
| DELETE | `/testcases/:testCaseId` | Delete test case |

## Contests `/api/dashboard/contests`

| Method | Path | Description |
|---|---|---|
| POST | `/` | Create contest |
| GET | `/` | List contests |
| GET | `/:contestId` | Contest detail |
| PUT | `/:contestId` | Update contest |
| DELETE | `/:contestId` | Delete contest |
| POST | `/:contestId/problems` | Attach problem (points, order) |
| DELETE | `/:contestId/problems/:problemId` | Detach problem |
| PATCH | `/:contestId/status` | Change status (DRAFT/SCHEDULED/RUNNING/ENDED/CANCELLED) |
| GET | `/:contestId/participants` | Participants list |
| GET | `/:contestId/leaderboard` | Leaderboard |
| POST | `/:contestId/clone` | Clone a contest |

## Users `/api/dashboard/users`

| Method | Path | Description |
|---|---|---|
| GET | `/` | List users (search/filter) |
| GET | `/:userId` | User detail |
| PUT | `/:userId` | Update user |
| PATCH | `/:userId/role` | Change role (USER/MODERATOR/ADMIN) |
| PATCH | `/:userId/activate` | Activate account |
| PATCH | `/:userId/deactivate` | Deactivate account |
| DELETE | `/:userId` | Delete user |

## Submissions `/api/dashboard/submissions`

| Method | Path | Description |
|---|---|---|
| GET | `/` | All submissions (filterable) |
| GET | `/:submissionId` | Submission detail |
| DELETE | `/:submissionId` | Delete submission |
| POST | `/:submissionId/rejudge` | Re-queue for judging |

## Editorials `/api/dashboard/editorials`

| Method | Path | Description |
|---|---|---|
| POST | `/problems/:problemId` | Create editorial for problem |
| GET | `/problems/:problemId` | Get editorial |
| PUT | `/:editorialId` | Update editorial |
| DELETE | `/:editorialId` | Delete editorial |
| POST | `/:editorialId/hints` | Add hint |
| GET | `/:editorialId/hints` | List hints |
| PUT | `/hints/:hintId` | Update hint |
| DELETE | `/hints/:hintId` | Delete hint |

## Analytics `/api/dashboard/analytics`

| Method | Path | Description |
|---|---|---|
| GET | `/dashboard` | Overview stats (users, submissions, contests) |
| GET | `/submissions` | Submission trends |
| GET | `/problems` | Problem statistics |

---

# WebSocket (optional)

When Kafka is enabled (`KAFKA_ENABLED=true`), connect to `wss://<api-domain>/ws` with `auth: { token: <jwt> }` (socket.io). Events:

- `submission:created` — `{ submissionId, problemId, status, timestamp }`
- `submission:finished` — `{ submissionId, problemId, status, score, time, memory, timestamp }`

Without Kafka, poll `GET /api/portal/submissions/:submissionId` instead.
