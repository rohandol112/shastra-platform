# System Design Document: Coding Platform & AI Automation Infrastructure

## 1. High-Level Design (HLD)

### 1.1 Architectural Overview

The system is designed as an event-driven, microservices-adjacent monolith with asynchronous worker processes for heavy workloads (code execution, AI email parsing, plagiarism detection).

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        PortalApp["Student Portal (Next.js / React)"]
        AdminDashboard["Admin & College Dashboard"]
        ClaudeAgent["AI Agents / External Clients"]
    end

    subgraph API_Layer["API Gateway & Web Server (Hono + Node.js)"]
        Router["Hono Router & CORS"]
        AuthMw["JWT Auth & RBAC Middleware"]
        
        subgraph Sub-Apps["Sub-App Controllers"]
            AuthCtrl["Auth Routes (/portal/auth)"]
            ContestCtrl["Contests & Leaderboard"]
            ProbCtrl["Problem Management"]
            SubCtrl["Submission Handler"]
            GmailCtrl["Gmail & Calendar Sync (/portal/gmail-sync)"]
            PlagCtrl["Plagiarism Engine"]
        end
    end

    subgraph Async_Queues["Messaging & Task Queues"]
        RabbitMQ["RabbitMQ (Job Queue)"]
        Kafka["Kafka (Event Streaming - Optional)"]
        Cron["node-cron (Gmail Background Sync)"]
    end

    subgraph Worker_Layer["Worker Nodes"]
        JudgeWorker["Submission Workers (worker.ts)"]
        Judge0["Judge0 Microservice Cluster"]
    end

    subgraph AI_External["External Services & APIs"]
        GroqAI["Groq AI API (llama-3.3-70b)"]
        GmailAPI["Google Gmail API"]
        GCalAPI["Google Calendar API"]
    end

    subgraph Persistence["Persistence & State Layer"]
        Postgres[(PostgreSQL Database)]
        Redis[(Redis Cache & Rate Limiter)]
    end

    Clients --> Router
    Router --> AuthMw
    AuthMw --> Sub-Apps

    SubCtrl -->|Publish Job| RabbitMQ
    RabbitMQ -->|Consume Job| JudgeWorker
    JudgeWorker -->|Execute Code| Judge0
    JudgeWorker -->|Save Result| Postgres
    JudgeWorker -->|Push Status| Redis

    GmailCtrl -->|Fetch Emails| GmailAPI
    GmailCtrl -->|Extract Event| GroqAI
    GmailCtrl -->|Create Event| GCalAPI

    Cron -->|Trigger Periodic Sync| GmailCtrl

    Sub-Apps --> Postgres
    Sub-Apps --> Redis
```

---

### 1.2 Core Components & Subsystems

```mermaid
graph TD
    A[Coding Platform System] --> B[Auth & RBAC Subsystem]
    A --> C[Problem & Contest Subsystem]
    A --> D[Code Execution & Judging Subsystem]
    A --> E[Plagiarism Detection Engine]
    A --> F[Gmail to Calendar AI Sync Subsystem]

    B --> B1[JWT Verification]
    B --> B2[Role Hierarchy: ADMIN, MODERATOR, COLLEGE_ADMIN, TEACHER, USER]

    C --> C1[Problem Bank & Test Cases]
    C --> C2[Live Contests & Leaderboard Freeze]

    D --> D1[RabbitMQ Task Queue]
    D --> D2[Judge0 API Bridge & Polling]
    D --> D3[WebSocket Live Output]

    E --> E1[AST Structural Similarity]
    E --> E2[Token Comparison Engine]

    F --> F1[Google OAuth2 Manager]
    F --> F2[Zero-Token Pre-Filter Heuristic]
    F --> F3[Groq AI Structured Extractor]
    F --> F4[Calendar Event Generator with Reminders]
```

---

## 2. Low-Level Design (LLD)

### 2.1 Database Schema (ERD)

```mermaid
erDiagram
    users ||--o{ submissions : places
    users ||--o{ contestParticipations : participates
    users ||--o{ google_tokens : owns
    users ||--o{ scanned_emails : scans
    users ||--o{ calendar_events : schedules
    colleges ||--o{ users : belongs_to
    problems ||--o{ testCases : contains
    problems ||--o{ submissions : evaluated_against
    contests ||--o{ contestProblems : contains
    contests ||--o{ contestParticipations : includes
    scanned_emails ||--o| calendar_events : generates

    users {
        uuid id PK
        string email UK
        string username UK
        string passwordHash
        string role
        boolean isActive
        uuid collegeId FK
        timestamp createdAt
    }

    google_tokens {
        uuid id PK
        uuid userId FK, UK
        string googleEmail
        text accessToken
        text refreshToken
        text[] scopes
        timestamp tokenExpiresAt
    }

    scanned_emails {
        uuid id PK
        uuid userId FK
        string messageId UK
        string subject
        string fromEmail
        text bodyText
        boolean isRelevant
        boolean parsed
        jsonb eventData
        integer groqTokensUsed
    }

    calendar_events {
        uuid id PK
        uuid userId FK
        uuid emailId FK, UK
        string googleEventId
        string summary
        string company
        string eventType
        timestamp startTime
        timestamp endTime
        boolean synced
        text syncError
    }

    submissions {
        uuid id PK
        uuid userId FK
        uuid problemId FK
        string language
        text code
        string status
        integer executionTime
        integer memoryUsed
        timestamp createdAt
    }
```

---

### 2.2 Detailed Execution Pipelines

#### A. Code Submission & Judging Pipeline

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant API as API Server (Hono)
    participant Queue as RabbitMQ
    participant Worker as Judge Worker Process
    participant Judge0 as Judge0 Sandbox
    participant DB as PostgreSQL
    participant WS as WebSocket Server

    User->>API: POST /portal/submissions (code, language, problemId)
    API->>DB: Create Submission record (status: PENDING)
    API->>Queue: Publish job { submissionId, code, language, testCases }
    API-->>User: 201 Created { submissionId, status: PENDING }
    
    Queue->>Worker: Consume judging task
    Worker->>Worker: Update status: JUDGING
    Worker->>Judge0: POST /submissions (batch submission)
    
    loop Poll Verdict
        Worker->>Judge0: GET /submissions/batch?tokens=...
    end

    Judge0-->>Worker: Final Verdict (ACCEPTED / TLE / WA / RE)
    Worker->>DB: Update Submission status, time, memory
    Worker->>WS: Push realtime result to user socket
```

#### B. Gmail → Google Calendar AI Automation Pipeline

```mermaid
sequenceDiagram
    autonumber
    actor User / Cron
    participant Orchestrator as Sync Orchestrator
    participant TokenRepo as Google Token Repo
    participant GmailAPI as Gmail API
    participant PreFilter as Heuristic Pre-Filter
    participant GroqAI as Groq AI (llama-3.3-70b)
    participant GCalAPI as Google Calendar API
    participant DB as PostgreSQL

    User / Cron->>Orchestrator: Trigger syncForUser(userId)
    Orchestrator->>TokenRepo: Get fresh Access Token
    Orchestrator->>GmailAPI: GET /messages (list recent unread/interview mail)
    GmailAPI-->>Orchestrator: Return raw messages & MIME text

    Orchestrator->>DB: Insert new messages into scanned_emails

    loop For each unprocessed email
        Orchestrator->>PreFilter: isRelevant(subject, from, body)
        Note over PreFilter: Checks domain & 2-tier keywords (0 tokens)
        PreFilter-->>Orchestrator: true / false
        Orchestrator->>DB: Update isRelevant
    end

    loop For each relevant email (isRelevant = true, parsed = false)
        Orchestrator->>GroqAI: parseEmail() with llama-3.3-70b
        GroqAI-->>Orchestrator: JSON { company, startDateTime, meetingLink, confidence }
        Orchestrator->>DB: Save eventData & token usage
    end

    loop For each un-synced event
        Orchestrator->>GCalAPI: Check existing event (extendedProperties dedup)
        alt Event not in Calendar
            Orchestrator->>GCalAPI: Create event with 4 reminders (3h, 2h, 1h, 10m)
            GCalAPI-->>Orchestrator: Return googleEventId
            Orchestrator->>DB: Mark synced = true
        end
    end

    Orchestrator-->>User / Cron: Return Sync Statistics
```

---

## 3. Design Patterns & System Principles

### 3.1 Design Patterns Employed

1. **Repository Pattern (`src/repositories/`)**:
   Encapsulates all SQL query execution away from business logic. Uses raw SQL via `db.raw(...)` for maximum performance with parameterized `$1, $2` bindings to guarantee SQL injection safety.

2. **Service-Controller Separation (`src/services/` & `src/controllers/`)**:
   Controllers only handle HTTP request parsing (using Zod v4 schemas) and formatting responses (`sendResult`). Services contain all core business logic and return standard `ServiceResult<T>` (`ok`/`fail`) objects.

3. **Producer-Consumer Pattern**:
   Web API acts as a high-throughput producer submitting tasks to RabbitMQ, while background worker instances act as independent consumers running isolated judging loops.

4. **Gatekeeper / Circuit Breaker Pattern**:
   The `emailPreFilter` heuristic acts as a zero-cost gatekeeper that protects the Groq LLM API from unneeded token consumption.

---

## 4. Key Performance & Scalability Design Decisions

| Challenge | Architectural Decision | Benefit |
|-----------|------------------------|---------|
| **Campus Exam Spikes** | In-memory token-bucket rate limiter per account + RabbitMQ queue buffering | Protects Judge0 from crashing during 5,000+ simultaneous exam starts |
| **LLM Token Costs** | 2-tier regex/domain pre-filter + 3,000 char body truncation | Reduces Groq API usage by 85–95% |
| **Duplicate Calendar Events** | Private `extendedProperties` tag (`sourceEmailId`) stored in Google Calendar | Ensures idempotent syncs across manual and automatic cron triggers |
| **ORM Bottlenecks** | Parameterized Knex raw SQL queries (`db.raw`) | Eliminates object mapping overhead during fast leaderboard recalculations |
