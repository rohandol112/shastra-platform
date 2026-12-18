# Gmail → Google Calendar Sync — Frontend API Documentation

**Base Production URL**: `https://nnixi70owzyzfiomblalf97w.195.35.7.46.sslip.io/api/portal/gmail-sync`  
**Base Local URL**: `http://localhost:3000/api/portal/gmail-sync`

---

## Authentication Header

Public endpoints (`GET /auth/url` and `GET /auth/callback`) **do not require** an Authorization header. They support direct **Google Sign-In / Signup**.

All other data and sync endpoints (`/sync`, `/emails`, `/events`, `/stats`, `/auth/status`, `/auth/disconnect`) require the standard Bearer token in the `Authorization` header:

```http
Authorization: Bearer <USER_PLATFORM_JWT>
```

If the token is missing or invalid:
```json
// HTTP 401 Unauthorized
{
  "success": false,
  "message": "Unauthorized access.",
  "code": "UNAUTHORIZED"
}
```

---

## Endpoint Overview

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/auth/url` | Get Google OAuth consent URL |
| `GET` | `/auth/callback?code=...` | Handle Google OAuth callback |
| `GET` | `/auth/status` | Check if user has connected Gmail |
| `DELETE` | `/auth/disconnect` | Disconnect Google account |
| `POST` | `/sync` | Trigger manual Gmail → Calendar sync |
| `GET` | `/emails` | Fetch list of scanned emails |
| `GET` | `/events` | Fetch list of calendar events |
| `GET` | `/stats` | Fetch sync & token usage statistics |

---

## 1. Get Google OAuth Consent URL

Returns the Google login URL to redirect the user to.

- **Method**: `GET`
- **Path**: `/auth/url`
- **Headers**: `Authorization: Bearer <JWT>` *(optional)* — send it when the user is
  already signed in and is **linking** Google to an existing account. The userId is
  round-tripped through the `state` param, because Google's redirect back to the API
  carries no Authorization header. Omit it for Google Sign-In / Sign-up.
- **Request Parameters**: None

### Success Response (`HTTP 200 OK`)
```json
{
  "success": true,
  "data": {
    "url": "https://accounts.google.com/o/oauth2/v2/auth?access_type=offline&scope=openid%20email%20profile%20https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fgmail.readonly%20https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fcalendar.events&prompt=consent&state=USER_ID&response_type=code&client_id=...&redirect_uri=..."
  }
}
```

### Usage Flow for Frontend:
1. User clicks **"Connect Gmail & Google Calendar"**.
2. Call `GET /auth/url`.
3. Redirect user's browser to `data.url`.
4. User completes Google consent screen. Google redirects back to `GOOGLE_REDIRECT_URI?code=...`.

---

## 2. OAuth Callback Handler

Exchanges the authorization code for Google tokens and links the account.

- **Method**: `GET`
- **Path**: `/auth/callback`
- **Headers**: `Authorization: Bearer <JWT>` *(optional)*
- **Query Parameters**:
  - `code` (string, required): Authorization code received from Google redirect.
  - `state` (string, optional): Echoed back from `/auth/url`. Holds the platform
    `userId` (link flow) or the literal `public_login` (sign-in flow).
  - `error` (string, optional): Sent by Google *instead of* `code` when the user
    declines consent (e.g. `access_denied`).

### Two ways this endpoint is reached

| `GOOGLE_REDIRECT_URI` points at | What happens |
|---|---|
| the **API** (`/api/portal/gmail-sync/auth/callback`) | The browser lands here directly. The API exchanges the code and **302-redirects** to `${APP_URL}/oauth/callback?success=true&token=…&email=…` (or `?success=false&error=…`). |
| the **frontend** (`/oauth/callback`) | The SPA receives the code and calls this endpoint with `Accept: application/json`; the JSON body below is returned. |

The redirect form is chosen only when the request `Accept`s `text/html`, i.e. a real
browser navigation.

`APP_URL` must be a **single** URL — the one app serving `/oauth/callback`. Several
frontends may share this API (that's what `CORS_ORIGINS` is for), but only one of
them owns the Gmail sync flow.

### Request Example
```http
GET /auth/callback?code=4/0AVG7fi...
```

### Success Response (`HTTP 200 OK`)
```json
{
  "success": true,
  "message": "Gmail account connected successfully.",
  "data": {
    "googleEmail": "user.name@gmail.com"
  }
}
```

### Failure Response (`HTTP 502 Bad Gateway`)
```json
{
  "success": false,
  "message": "Failed to sync emails from Gmail.",
  "code": "GMAIL_SYNC_FAILED"
}
```

---

## 3. Get Connection Status

Checks if the logged-in user has linked their Gmail account.

- **Method**: `GET`
- **Path**: `/auth/status`
- **Headers**: `Authorization: Bearer <JWT>`

### Success Response — Connected (`HTTP 200 OK`)
```json
{
  "success": true,
  "message": "Sync status fetched successfully.",
  "data": {
    "connected": true,
    "googleEmail": "user.name@gmail.com"
  }
}
```

### Success Response — Not Connected (`HTTP 200 OK`)
```json
{
  "success": true,
  "message": "Sync status fetched successfully.",
  "data": {
    "connected": false,
    "googleEmail": null
  }
}
```

---

## 4. Disconnect Google Account

Revokes permissions with Google and removes tokens from the database.

- **Method**: `DELETE`
- **Path**: `/auth/disconnect`
- **Headers**: `Authorization: Bearer <JWT>`

### Success Response (`HTTP 200 OK`)
```json
{
  "success": true,
  "message": "Gmail account disconnected."
}
```

### Failure Response (`HTTP 403 Forbidden`)
```json
{
  "success": false,
  "message": "Gmail account not connected. Please link your Google account first.",
  "code": "GMAIL_NOT_CONNECTED"
}
```

---

## 5. Trigger Manual Sync

Triggers the full pipeline: **Fetch Gmail → Pre-filter → Groq AI Parse → Sync to Google Calendar (with 4 reminders)**.

- **Method**: `POST`
- **Path**: `/sync`
- **Headers**: `Authorization: Bearer <JWT>`
- **Body**: None

### Success Response (`HTTP 200 OK`)
```json
{
  "success": true,
  "message": "Events synced to Google Calendar.",
  "data": {
    "fetched": 15,
    "newStored": 3,
    "relevant": 2,
    "parsed": 2,
    "eventsCreated": 2,
    "eventsSynced": 2,
    "errors": []
  }
}
```

### Failure Response — Not Connected (`HTTP 403 Forbidden`)
```json
{
  "success": false,
  "message": "Gmail account not connected. Please link your Google account first.",
  "code": "GMAIL_NOT_CONNECTED"
}
```

---

## 6. List Scanned Emails

Retrieves scanned emails stored in the system.

**Every message a scan fetches is stored here, not just the relevant ones** —
including Spam and Trash. `isRelevant` is `null` until the pre-filter has run,
then `true`/`false`; `parsed` flips once the AI extraction step has looked at it.
So this endpoint is a complete record of what was scanned, and the `isRelevant` /
`parsed` filters are how you narrow it down.

Each row carries `googleUserId` (the stable Google `sub`) and `googleEmail`,
identifying which connected Google account the message came from.

- **Method**: `GET`
- **Path**: `/emails`
- **Headers**: `Authorization: Bearer <JWT>`
- **Query Parameters**:
  - `page` (number, optional, default: `1`)
  - `limit` (number, optional, default: `20`, max: `100`)
  - `isRelevant` (string, optional: `'true'` \| `'false'`)
  - `parsed` (string, optional: `'true'` \| `'false'`)

### Request Example
```http
GET /emails?page=1&limit=10&isRelevant=true
```

### Success Response (`HTTP 200 OK`)
```json
{
  "success": true,
  "message": "Emails fetched successfully.",
  "data": {
    "emails": [
      {
        "id": "c1f7a8b9-1234-4567-890a-bcdef1234567",
        "userId": "00000000-0000-0000-0000-000000000001",
        "googleUserId": "112233445566778899000",
        "googleEmail": "user.name@gmail.com",
        "messageId": "18f92a1b3c4d",
        "threadId": "18f92a1b3c4d",
        "subject": "Interview Invitation: Senior Software Engineer at Google",
        "fromEmail": "recruiter@google.com",
        "receivedAt": "2026-07-26T14:30:00.000Z",
        "snippet": "Hi John, We would like to invite you for a 60-minute technical interview...",
        "bodyText": "Hi John,\nWe would like to invite you for a 60-minute technical interview...",
        "isRelevant": true,
        "parsed": true,
        "eventData": {
          "company": "Google",
          "eventType": "interview",
          "startDateTime": "2026-07-30T15:00:00Z",
          "endDateTime": "2026-07-30T16:00:00Z",
          "location": "Remote",
          "meetingLink": "https://meet.google.com/abc-defg-hij",
          "confidence": 0.95
        },
        "groqTokensUsed": 412,
        "createdAt": "2026-07-27T00:00:00.000Z"
      }
    ],
    "total": 1
  }
}
```

---

## 7. List Calendar Events

Retrieves parsed interview/OA events with Google Calendar sync status.

- **Method**: `GET`
- **Path**: `/events`
- **Headers**: `Authorization: Bearer <JWT>`
- **Query Parameters**:
  - `page` (number, optional, default: `1`)
  - `limit` (number, optional, default: `20`, max: `100`)
  - `synced` (string, optional: `'true'` \| `'false'`)
  - `upcoming` (string, optional: `'true'` \| `'false'`, default: `'true'`)

### Request Example
```http
GET /events?upcoming=true&page=1&limit=10
```

### Success Response (`HTTP 200 OK`)
```json
{
  "success": true,
  "message": "Events fetched successfully.",
  "data": {
    "events": [
      {
        "id": "e8d9c0a1-5678-9012-3456-7890abcdef12",
        "userId": "00000000-0000-0000-0000-000000000001",
        "emailId": "c1f7a8b9-1234-4567-890a-bcdef1234567",
        "googleEventId": "7v9a1b2c3d4e5f6g7h8i9j",
        "summary": "Google — interview",
        "company": "Google",
        "eventType": "interview",
        "startTime": "2026-07-30T15:00:00.000Z",
        "endTime": "2026-07-30T16:00:00.000Z",
        "location": "Remote",
        "meetingLink": "https://meet.google.com/abc-defg-hij",
        "description": "Company: Google\nType: interview\nMeeting link: https://meet.google.com/abc-defg-hij",
        "synced": true,
        "syncError": null,
        "createdAt": "2026-07-27T00:00:00.000Z",
        "updatedAt": "2026-07-27T00:00:00.000Z"
      }
    ],
    "total": 1
  }
}
```

---

## 8. Get Sync Statistics

Aggregated metrics for emails scanned, AI parsing tokens used, and Google Calendar sync counts.

- **Method**: `GET`
- **Path**: `/stats`
- **Headers**: `Authorization: Bearer <JWT>`

### Success Response (`HTTP 200 OK`)
```json
{
  "success": true,
  "message": "Sync stats fetched successfully.",
  "data": {
    "emails": {
      "totalEmails": 45,
      "relevantEmails": 8,
      "parsedEmails": 8,
      "totalTokensUsed": 3280
    },
    "events": {
      "totalEvents": 6,
      "syncedEvents": 6,
      "upcomingEvents": 4,
      "failedSyncs": 0
    }
  }
}
```

---

## Error Codes Reference

| Error Code | HTTP Status | Description | Action for Frontend |
|------------|-------------|-------------|---------------------|
| `UNAUTHORIZED` | 401 | Missing or expired JWT token | Redirect user to login page |
| `GMAIL_NOT_CONNECTED` | 403 | User hasn't linked Google account | Show "Connect Gmail" button |
| `GMAIL_SYNC_FAILED` | 502 | Gmail API call failed | Show retry button |
| `CALENDAR_SYNC_FAILED` | 502 | Google Calendar API creation failed | Show error alert |
| `GROQ_PARSING_FAILED` | 502 | AI extraction failed | Show warning banner |
| `ALREADY_SYNCED` | 409 | Event is already on Calendar | Inform user event is already synced |

---

## Local Setup Checklist

**Ports**: API on `3000`, frontend dev server on `5173` (the Vite dev proxy forwards
`/api` → `http://localhost:3000`, so the browser stays same-origin and CORS never applies).

Backend `.env`:

```env
PORT=3000
# SINGLE URL — where the OAuth callback returns the browser. Never a list.
APP_URL=http://localhost:5173
FRONTEND_URL=http://localhost:5173
# This is the one that takes a comma-separated list.
CORS_ORIGINS=http://localhost:5173,http://localhost:3000

GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=http://localhost:3000/api/portal/gmail-sync/auth/callback

# Required — without it no email is ever turned into a calendar event.
GROQ_API_KEY=...

GMAIL_SYNC_INTERVAL_MINUTES=15   # 1-59, or 60+ for an hourly schedule
GMAIL_MAX_RESULTS_PER_SCAN=20
```

In the **Google Cloud Console** (APIs & Services → Credentials → your OAuth client):

1. Add the exact `GOOGLE_REDIRECT_URI` above to *Authorized redirect URIs* — it must
   match character for character or Google returns `redirect_uri_mismatch`.
2. Enable the **Gmail API** and the **Google Calendar API** for the project.
3. On the OAuth consent screen add the scopes `gmail.readonly` and `calendar.events`.
   While the app is in *Testing*, add each tester under *Test users*, otherwise consent
   fails with `access_denied`.

### Re-authorization

If the user revokes access from their Google account, the stored refresh token is
permanently dead. The API detects this (`invalid_grant`), deletes the stored token, and
subsequent calls return `GMAIL_NOT_CONNECTED` (403) — so the frontend should show
"Connect Gmail" again rather than a retry button.

---

## Scanning & Storage Model

The pipeline deliberately separates **what is stored** from **what is acted on**:

```
Gmail  ──►  scanned_emails (EVERY message, incl. Spam/Trash)
              │
              ├─ pre-filter (free, keyword/domain heuristic)  ──►  isRelevant = true|false
              │
              ├─ Groq AI extraction (only isRelevant = true)  ──►  eventData, parsed = true
              │
              └─ calendar_events  ──►  Google Calendar
```

Both post-fetch stages process **newest first** (`receivedAt DESC`, with a
deterministic tie-break). The AI stage sees only rows the pre-filter marked
`isRelevant = true`, so when its per-sync limit truncates a backlog it is always
the stalest emails that wait for the next run — never the freshest.

The pre-filter passes an email only if it comes from a known ATS/recruiting
domain, contains an unambiguous phrase ("technical round", "online assessment"),
or carries two distinct job-context terms *plus* a date/time or scheduling signal
*and* doesn't read as bulk marketing. Matching is word-boundary based: an earlier
substring rule treated "OA" as decisive, which passed "cocoa", "whoa" and
"quinoa" straight through to the paid AI step.

Nothing is discarded at fetch time. A message that turns out to be a shipping
notification is still written to `scanned_emails` with `isRelevant = false`; it
simply never reaches the paid AI step. That keeps `/emails` a faithful audit log
of what the app looked at, and means re-classifying later needs no re-fetch.

### Scan controls

| Variable | Default | Effect |
|---|---|---|
| `GMAIL_SCAN_ALL_MAIL` | `true` | Pull every message in the window. Set `false` to let Gmail pre-narrow to recruiting keywords. |
| `GMAIL_INCLUDE_SPAM` | `true` | Adds `in:anywhere`, covering Spam and Trash. Gmail search excludes both by default. |
| `GMAIL_SCAN_DAYS` | `14` | How far back a scan reaches. |
| `GMAIL_MAX_RESULTS_PER_SCAN` | `200` | Hard cap per scan, applied across paginated pages. |

The cap and the window together bound the work: a scan never walks the whole
mailbox, it walks *at most* `GMAIL_MAX_RESULTS_PER_SCAN` messages from the last
`GMAIL_SCAN_DAYS` days. Raising either raises Gmail API usage and table growth
proportionally — the AI step stays bounded separately at 25 emails per sync.

### Deduplication

`(userId, messageId)` is unique, so re-scanning is idempotent: `newStored` in the
sync response counts only genuinely new rows. A partial unique index on
`(googleUserId, messageId)` additionally prevents cross-mailbox id collisions
when a user connects a different Google account.
