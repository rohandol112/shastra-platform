// API client for the SHASTRA coding-platform backend.
// All shapes below mirror the Express backend (coding-platform) responses.

// By default all requests go through the Next.js same-origin proxy (/backend →
// BACKEND_URL, see next.config.mjs). That avoids CORS entirely and lets an
// HTTPS frontend (e.g. Vercel) talk to the plain-HTTP backend without the
// browser blocking mixed content. Set NEXT_PUBLIC_API_URL to call it directly.
export const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL || "/backend").replace(/\/+$/, "")
const API_BASE = API_ORIGIN + "/api"

// ---------- Shared types ----------

export interface FieldError {
  field: string
  message: string
}

export class ApiError extends Error {
  status: number
  errors?: FieldError[]
  retryAfter?: number

  constructor(status: number, message: string, errors?: FieldError[], retryAfter?: number) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.errors = errors
    this.retryAfter = retryAfter
  }
}

export interface Pagination {
  page: number
  limit: number
  total: number
  totalPages: number
}

export type Difficulty = "EASY" | "MEDIUM" | "HARD"
export type UserRole = "USER" | "ADMIN" | "MODERATOR" | "COLLEGE_ADMIN" | "TEACHER" | "PROBLEM_SETTER"
export type ContestStatus = "DRAFT" | "SCHEDULED" | "RUNNING" | "ENDED" | "CANCELLED"
export type ContestType = "PUBLIC" | "PRIVATE" | "COLLEGE"
export type ProblemType = "STANDARD" | "AI_ASSISTED" | "PROMPT_ENGINEERING"
export type AiSubtype = "DEBUGGING" | "FEATURE_DEVELOPMENT"
export type SectionKind = "CODING" | "APTITUDE" | "TECHNICAL" | "AI_ASSISTED_CODE" | "PROMPT_ENGINEERING"
export type AssessmentMode = "LEGACY" | "FLEXIBLE" | "SEQUENTIAL"
export type SubmissionStatus =
  | "QUEUED"
  | "RUNNING"
  | "COMPILE_ERROR"
  | "WRONG_ANSWER"
  | "TIME_LIMIT_EXCEEDED"
  | "RUNTIME_ERROR"
  | "MEMORY_LIMIT_EXCEEDED"
  | "ACCEPTED"
  | "PARTIAL"
  | "FAILED"

export interface AuthUser {
  id: string
  username: string
  email: string | null
  phone?: string | null
  firstName: string | null
  lastName: string | null
  avatar?: string | null
  role: UserRole
  gender?: string | null
  collegeName?: string | null
  isActive?: boolean
  isVerified?: boolean
  createdAt?: string
  collegeId?: string | null
  uid?: string | null
}

export interface College {
  id: string
  name: string
  code: string
  isActive: boolean
  createdAt: string
  studentCount?: number
  staffCount?: number
}

export interface StudentRow {
  id: string
  uid: string | null
  username: string
  email: string | null
  phone: string | null
  firstName: string | null
  lastName: string | null
  isActive: boolean
  createdAt: string
  lastLoginAt: string | null
}

export interface BulkImportResult {
  created: number
  skipped: number
  failed: number
  total: number
  errors: { uid: string; reason: string }[]
  loginHint: string
}

// ---------- Plagiarism ----------

export interface PlagiarismContestSummary {
  id: string
  title: string
  slug: string
  status: ContestStatus
  startTime: string
  endTime: string
  reportCount: number
  pendingCount: number
  confirmedCount: number
  lastDetectedAt: string | null
}

export interface PlagiarismReportRow {
  id: string
  similarity: number
  fingerprintScore: number
  embeddingScore: number | null
  status: "PENDING" | "CONFIRMED" | "DISMISSED"
  detectedAt: string
  problemId: string
  problemTitle: string
  userAId: string
  userA: string
  userBId: string
  userB: string
  matchedLines: number
}

export interface PlagiarismReportDetail {
  id: string
  problemId: string
  problemTitle: string
  problemSlug: string
  contestId: string
  userAId: string
  userA: string
  userBId: string
  userB: string
  submissionAId: string
  submissionBId: string
  similarity: number
  fingerprintScore: number
  embeddingScore: number | null
  matchedLinesA: number[]
  matchedLinesB: number[]
  codeA: string
  codeB: string
  languageA: string
  languageB: string
  status: "PENDING" | "CONFIRMED" | "DISMISSED"
  detectedAt: string
  reviewedBy: string | null
  reviewedAt: string | null
}

export interface PlagiarismScanJob {
  jobId?: string
  status: "PENDING" | "COMPLETED" | "FAILED"
  progress?: { done: number; total: number; reportsCreated?: number } | null
  reportsCreated?: number
  problemsScanned?: number
  comparisons?: number
  error?: string
}

export interface ProblemListItem {
  id: string
  title: string
  slug: string
  difficulty: Difficulty
  tags: string[]
  timeLimit: number
  memoryLimit: number
  createdAt: string
  totalSubmissions: number
  acceptedCount: number
  acceptanceRate: number
  isSolved?: boolean
}

export interface SampleTestCase {
  id: string
  input: string
  expectedOutput: string
  explanation?: string | null
  orderIndex: number
}

export interface ProblemExample {
  input: string
  output: string
  explanation?: string
}

export interface ProblemDetail {
  id: string
  title: string
  slug: string
  difficulty: Difficulty
  tags: string[]
  statement: string
  inputFormat?: string | null
  outputFormat?: string | null
  constraints?: string | null
  examples?: ProblemExample[] | null
  hints?: string | null
  timeLimit: number
  memoryLimit: number
  sampleTestCases: SampleTestCase[]
  hasEditorial: boolean
  hintsAvailable: number
  totalSubmissions: number
  acceptedCount: number
  acceptanceRate: number
  userSolved: boolean
  userAttempts: number
  type?: ProblemType
  aiSubtype?: AiSubtype | null
  aiEnabled?: boolean
  aiTokenBudget?: number | null
  starterCode?: string | Record<string, string> | null
  aiAllowedFullCode?: boolean
}

export interface ContestListItem {
  id: string
  title: string
  slug: string
  description: string
  startTime: string
  endTime: string
  duration: number
  type: ContestType
  status: ContestStatus
  maxParticipants?: number | null
  registrationDeadline?: string | null
  participantCount: number
  problemCount: number
  assessmentMode?: AssessmentMode
}

export interface ContestProblemItem {
  problemId: string
  title: string
  slug: string
  difficulty: Difficulty
  points: number
  bonusPoints: number
  orderIndex: number
  timeLimit: number
  memoryLimit: number
  questionTimeLimitMinutes?: number | null
  solvedCount: number
}

export interface ContestDetail extends ContestListItem {
  rules?: string | null
  prizes?: string | null
  problems: ContestProblemItem[]
  isRegistered: boolean
  isFinished: boolean
  userRank: number | null
  userScore: number
}

export interface AssessmentSectionSummary {
  id: string
  kind: SectionKind
  title: string
  instructions?: string | null
  orderIndex: number
  durationMinutes?: number | null
  totalMarks: number
  questionCount: number
  problemCount: number
  status: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "TIMED_OUT"
  startedAt?: string | null
  expiresAt?: string | null
  score?: number | null
}

export interface AssessmentPaper {
  contest: {
    id: string
    title: string
    slug: string
    status: ContestStatus
    startTime: string
    endTime: string
    duration: number
    assessmentMode: AssessmentMode
  }
  sections: AssessmentSectionSummary[]
}

export interface AssessmentQuestionOption {
  id: string
  questionId: string
  optionKey: string
  optionText: string
  orderIndex: number
  imageMediaId?: string | null
  imageUrl?: string | null
}

export interface AssessmentQuestion {
  questionId: string
  title: string
  questionText: string
  category?: string | null
  difficulty?: string | null
  marks: number
  negativeMarks: number
  orderIndex: number
  questionTimeLimitMinutes?: number | null
  options: AssessmentQuestionOption[]
  selectedOptionId?: string | null
  imageMediaId?: string | null
}

export interface AssessmentProblem {
  id: string
  title: string
  slug: string
  difficulty: Difficulty
  statement: string
  constraints?: string | null
  inputFormat?: string | null
  outputFormat?: string | null
  type: ProblemType
  aiSubtype?: AiSubtype | null
  aiEnabled?: boolean
  aiTokenBudget?: number | null
  starterCode?: string | Record<string, string> | null
  aiAllowedFullCode?: boolean
  questionTimeLimitMinutes?: number | null
  points: number
  bonusPoints: number
  orderIndex: number
  sampleTestCases: SampleTestCase[]
  userSubmission?: {
    id: string
    status: string
    score: number
    submittedAt: string
  } | null
}

export interface AssessmentSectionStart {
  attemptId: string
  section: {
    id: string
    kind: SectionKind
    title: string
    instructions?: string | null
    durationMinutes?: number | null
    totalMarks: number
    aiTokenBudget?: number | null
  }
  status: AssessmentSectionSummary["status"]
  startedAt: string
  expiresAt?: string | null
  questions?: AssessmentQuestion[]
  problems?: AssessmentProblem[]
}

export interface AiMessage {
  id: string
  role: "user" | "assistant" | "system"
  content: string
  createdAt: string
}

export interface AiSession {
  sessionId: string
  tokensUsed: number
  tokensReserved: number
  tokenBudget: number
  remainingTokens: number | null
  availableTokens: number | null
  freeTokens?: number | null
  budgetEnforced: boolean
  maxOutputTokens: number
  contextTokenLimit: number
  contextTokensUsed: number
  activeModel?: string | null
  messages: AiMessage[]
}

export interface AiChatDone {
  done: true
  provider?: string
  model?: string
  tokensUsed: number
  tokensReserved: number
  tokenBudget: number
  remainingTokens: number | null
  availableTokens: number | null
  freeTokens?: number | null
  budgetEnforced: boolean
  maxOutputTokens: number
  contextTokenLimit: number
  contextTokensUsed: number
}

export interface PromptCaseResult {
  testCaseId?: string
  index?: number
  status: string
  passed?: boolean
  score?: number
  isHidden?: boolean
  output?: string | null
  actualOutput?: string | null
  expectedOutput?: string | null
  input?: string | null
  feedback?: string
  hidden?: boolean
  timeMs?: number
  executionTimeMs?: number
}

export interface PromptTestResult {
  problemId: string
  runsRemaining: number
  passedCount: number
  totalCount: number
  score?: number
  aggregateStatus: string
  cases: PromptCaseResult[]
}

export interface PromptJobStatus {
  jobId: string
  submissionId: string
  status: string
  jobStatus: string
  score: number | null
  passedCount: number | null
  totalCount: number | null
  cases: PromptCaseResult[] | null
  error: string | null
  provider?: string | null
  model?: string | null
  configVersion?: string | null
  createdAt?: string
  completedAt?: string | null
}

export interface AssessmentDraft {
  id: string
  userId: string
  contestId: string | null
  sectionId: string | null
  attemptId: string | null
  problemId: string
  kind: "CODE" | "PROMPT"
  content: Record<string, unknown>
  version: number
  updatedAt: string
}

export interface LeaderboardUser {
  id: string
  username: string
  firstName: string | null
  lastName: string | null
  avatar?: string | null
}

export interface ContestLeaderboardEntry {
  rank: number
  user: LeaderboardUser
  score: number
  penalty: number
  problemsSolved: number
  lastSubmissionAt: string | null
}

export interface GlobalLeaderboardEntry {
  rank: number
  user: LeaderboardUser
  problemsSolved: number
  totalScore: number
  contestsParticipated: number
}

export interface SubmissionSummary {
  id: string
  status: SubmissionStatus
  language: string
  time?: number | null
  memory?: number | null
  score?: number | null
  createdAt: string
  judgedAt?: string | null
  problem?: { id: string; title: string; slug: string; difficulty?: Difficulty }
}

export interface SubmissionDetail extends SubmissionSummary {
  userId: string
  problemId: string
  contestId?: string | null
  code?: string
  stdout?: string | null
  stderr?: string | null
  compileOutput?: string | null
  testCaseResults?: { testCaseId: string; status: string; time?: number; memory?: number }[] | null
  isOwner?: boolean
  contest?: { id: string; title: string; slug: string } | null
}

export interface RunResult {
  runId: string
  status: string
  language: string
  time: number
  memory: number
  stdout: string | null
  stderr: string | null
  compilationError: string | null
}

export interface SampleCaseResult {
  index: number
  input: string
  expectedOutput: string
  actualOutput: string | null
  status: string
  time: number
  memory: number
}

export interface SampleRunResult {
  runId: string
  kind: "samples"
  status: string
  cases: SampleCaseResult[]
  passed: number
  total: number
  compileOutput?: string | null
  stderr?: string | null
}

export interface MyStatistics {
  totalSubmissions: number
  acceptedSubmissions: number
  problemsSolved: number
  contestsParticipated: number
  acceptanceRate: number
}

export interface MyProfile extends AuthUser {
  statistics: MyStatistics
  recentSubmissions: SubmissionSummary[]
}

export interface ActivityDay {
  date: string
  submissions: number
  accepted: number
}

export interface UserRank {
  globalRank: number | null
  totalUsers: number
  score: number
  problemsSolved: number
  percentile: number
}

export interface PublicProfile {
  username: string
  firstName: string | null
  lastName: string | null
  avatar?: string | null
  memberSince: string
  statistics: {
    problemsSolved: number
    totalSubmissions: number
    contestsParticipated: number
    easyProblems: number
    mediumProblems: number
    hardProblems: number
  }
  recentSubmissions: {
    problemTitle: string
    problemSlug: string
    difficulty: Difficulty
    status: SubmissionStatus
    language: string
    createdAt: string
  }[]
}

// ---------- Admin (dashboard) types ----------

export interface AdminUser {
  id: string
  email: string | null
  username: string
  firstName: string | null
  lastName: string | null
  phone?: string | null
  role: UserRole
  isActive: boolean
  isVerified: boolean
  lastLoginAt: string | null
  createdAt: string
  submissionCount?: number
  contestCount?: number
  // raw shape the backend actually sends on the list endpoint — normalized
  // into submissionCount/contestCount by adminApi.users() below
  _count?: { submissions?: number; contestParticipations?: number }
}

export interface AdminAnalytics {
  users: { total: number; active: number }
  problems: { total: number; published: number }
  contests: { total: number; active: number }
  submissions: { total: number; today: number }
  recentUsers: { id: string; username: string; email: string; createdAt: string }[]
  popularProblems: {
    id: string
    title: string
    slug: string
    submissionCount: number
    _count?: { submissions?: number }
  }[]
  upcomingContests: { id: string; title: string; startTime: string }[]
}

export interface AdminProblem {
  id: string
  title: string
  slug: string
  difficulty: Difficulty
  tags?: string[]
  type?: ProblemType
  aiSubtype?: AiSubtype | null
  aiEnabled?: boolean
  aiTokenBudget?: number | null
  aiAllowedFullCode?: boolean
  starterCode?: string | Record<string, string> | null
  questionTimeLimitMinutes?: number | null
  isPublic: boolean
  submissionCount?: number
  createdAt: string
  _count?: { submissions?: number; testCases?: number }
}

export interface AdminProblemDetail extends AdminProblem {
  statement: string
  inputFormat: string | null
  outputFormat: string | null
  constraints: string | null
  examples: ProblemExample[] | null
  hints: string | null
  timeLimit: number
  memoryLimit: number
  questionTimeLimitMinutes?: number | null
  aiSystemPrompt?: string | null
  testCases?: AdminTestCase[]
}

export interface ImportResult {
  imported: number
  skipped: number
  problems: { id: string; title: string; slug: string; testCases: number }[]
  errors: { title: string; reason: string }[]
}

export interface AdminContestProblem {
  id: string
  problemId: string
  points: number
  bonusPoints: number
  orderIndex: number
  questionTimeLimitMinutes?: number | null
  problem: {
    id: string
    title: string
    slug: string
    difficulty: Difficulty
    timeLimit: number
    memoryLimit: number
    questionTimeLimitMinutes?: number | null
  }
}

export interface AdminContestDetail {
  id: string
  title: string
  slug: string
  description: string | null
  startTime: string
  endTime: string
  duration: number
  type: ContestType
  status: ContestStatus
  rules?: string | null
  prizes?: string | null
  maxParticipants?: number | null
  registrationDeadline?: string | null
  isPublic: boolean
  assessmentMode?: AssessmentMode
  problems?: AdminContestProblem[]
}

export interface AdminTestCase {
  id: string
  input: string
  expectedOutput: string
  isHidden: boolean
  points: number
  orderIndex: number
  explanation?: string | null
  evaluatorType?: "EXACT_MATCH" | "NORMALIZED_EXACT_MATCH" | "REGEX" | "JSON" | "NUMERIC"
  evaluatorConfig?: Record<string, unknown> | null
}

export interface AdminAssessmentSection {
  id: string
  contestId: string
  kind: SectionKind
  title: string
  instructions?: string | null
  orderIndex: number
  durationMinutes?: number | null
  isEnabled: boolean
  questionsToServe?: number | null
  shuffleQuestions?: boolean
  aiTokenBudget?: number | null
  totalMarks: number
  problems: Array<{
    sectionId: string
    problemId: string
    title: string
    slug: string
    difficulty: Difficulty
    type?: ProblemType
    aiSubtype?: AiSubtype | null
    points: number
    bonusPoints: number
    orderIndex: number
    starterCode?: string | Record<string, string> | null
    questionTimeLimitMinutes?: number | null
    defaultQuestionTimeLimitMinutes?: number | null
  }>
  questions: Array<{
    sectionId: string
    questionId: string
    title: string
    questionText: string
    marks: number
    negativeMarks: number
    orderIndex: number
    options: AssessmentQuestionOption[]
    questionTimeLimitMinutes?: number | null
    defaultQuestionTimeLimitMinutes?: number | null
  }>
}

export interface AdminQuestionBankItem {
  id: string
  title: string
  questionText: string
  category?: string | null
  difficulty?: string | null
  points?: number
  negativePoints?: number
  marks?: number
  negativeMarks?: number
  questionTimeLimitMinutes?: number | null
  options?: AssessmentQuestionOption[]
}

export interface GenerateTestCasesRequest {
  generatorCode: string
  generatorLanguage: string
  solutionCode: string
  solutionLanguage: string
  count: number
  isHidden: boolean
  points: number
}

export interface GenerateTestCasesJob {
  jobId?: string
  status: "PENDING" | "COMPLETED" | "FAILED"
  progress?: { done: number; total: number } | null
  created?: number
  testCases?: AdminTestCase[]
  error?: string
}

// Declarative input-spec: describe the SHAPE of a valid input (no generator
// program). Operands (min/max/count/len) are strings in the UI — a number, a
// big integer like "1000000000000000000", or the name of an earlier int field.
export type InputSpecField =
  | { kind: "int"; name?: string; min: string; max: string }
  | { kind: "ints"; count: string; min: string; max: string; layout: "lines" | "spaced" }
  | { kind: "string"; minLen: string; maxLen: string; alphabet: string }

export interface GenerateFromSolutionRequest {
  solutionCode: string
  solutionLanguage: string
  spec: { fields: InputSpecField[] }
  count: number
  isHidden: boolean
  points: number
}

export interface AdminSubmissionUser {
  id: string
  email: string | null
  username: string
  firstName: string | null
  lastName: string | null
}

export interface AdminSubmissionProblem {
  id: string
  title: string
  slug: string
  difficulty: Difficulty
  timeLimit?: number
  memoryLimit?: number
}

export interface TestCaseResult {
  testCaseId: string
  status: string
  time: number
  memory: number
  points: number
}

export interface AdminSubmissionListItem {
  id: string
  userId: string
  problemId: string
  contestId: string | null
  language: string
  status: SubmissionStatus
  score: number | null
  time: number | null
  memory: number | null
  createdAt: string
  judgedAt: string | null
  user: AdminSubmissionUser
  problem: AdminSubmissionProblem
}

export interface AdminSubmissionDetail extends AdminSubmissionListItem {
  code: string
  stdout: string | null
  stderr: string | null
  compileOutput: string | null
  testCaseResults: TestCaseResult[] | null
}

// ---------- Core fetch helper ----------

let authToken: string | null = null

/** Called by the auth store whenever the token changes. */
export function setAuthToken(token: string | null) {
  authToken = token
  if (typeof window !== "undefined") {
    if (token) {
      localStorage.setItem("jwt_token", token)
    } else {
      localStorage.removeItem("jwt_token")
    }
  }
}

export function getAuthToken() {
  if (!authToken && typeof window !== "undefined") {
    authToken = localStorage.getItem("jwt_token")
  }
  return authToken
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  body?: unknown
  query?: Record<string, string | number | boolean | undefined | null>
  signal?: AbortSignal
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, query, signal } = options

  let url = `${API_BASE}${path}`
  if (query) {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== "") {
        params.set(key, String(value))
      }
    }
    const qs = params.toString()
    if (qs) url += `?${qs}`
  }

  const headers: Record<string, string> = {}
  if (body !== undefined) headers["Content-Type"] = "application/json"
  if (authToken) headers["Authorization"] = `Bearer ${authToken}`

  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err
    throw new ApiError(0, "Cannot reach the server. Check your connection and try again.")
  }

  let payload: any = null
  try {
    payload = await response.json()
  } catch {
    // non-JSON response (e.g. 502 from proxy)
  }

  if (!response.ok) {
    const message =
      payload?.message || `Request failed with status ${response.status}`
    throw new ApiError(response.status, message, payload?.errors, payload?.data?.retryAfter)
  }

  return (payload?.data ?? payload) as T
}

// ---------- Auth ----------

export const authApi = {
  register(data: {
    email: string
    password: string
    confirmPassword: string
    firstName: string
    lastName: string
    username?: string
    phone?: string
  }) {
    return request<{ user: AuthUser; token: string }>("/portal/auth/jwt/register", {
      method: "POST",
      body: data,
    })
  },

  login(identifier: string, password: string) {
    return request<{ user: AuthUser; token: string }>("/portal/auth/jwt/login", {
      method: "POST",
      body: { identifier, password },
    })
  },

  profile() {
    return request<AuthUser>("/portal/auth/jwt/profile")
  },

  changePassword(oldPassword: string, newPassword: string, confirmNewPassword: string) {
    return request<void>("/portal/auth/jwt/change-password", {
      method: "PUT",
      body: { oldPassword, newPassword, confirmNewPassword },
    })
  },
}

// ---------- Problems ----------

export const problemsApi = {
  list(params: {
    page?: number
    limit?: number
    difficulty?: Difficulty
    tags?: string
    search?: string
    sortBy?: string
    sortOrder?: "asc" | "desc"
  } = {}) {
    return request<{ problems: ProblemListItem[]; pagination: Pagination }>("/portal/problems", {
      query: params,
    })
  },

  bySlug(slug: string) {
    return request<ProblemDetail>(`/portal/problems/${encodeURIComponent(slug)}`)
  },

  async tags() {
    // Backend wraps this as { tags: [...] }, not a bare array.
    const result = await request<{ tags: { tag: string; count: number }[] }>("/portal/problems/tags")
    return result.tags
  },

  solved() {
    return request<{ count: number; problemIds: string[] }>("/portal/problems/solved")
  },
}

// ---------- Contests ----------

export const contestsApi = {
  list(params: {
    page?: number
    limit?: number
    status?: ContestStatus
    type?: ContestType
    search?: string
    sortBy?: string
    sortOrder?: "asc" | "desc"
  } = {}) {
    return request<{ contests: ContestListItem[]; pagination: Pagination }>("/portal/contests", {
      query: params,
    })
  },

  bySlug(slug: string) {
    return request<ContestDetail>(`/portal/contests/${encodeURIComponent(slug)}`)
  },

  paper(contestIdOrSlug: string) {
    return request<AssessmentPaper>(`/portal/contests/${encodeURIComponent(contestIdOrSlug)}/sections`)
  },

  startSection(contestIdOrSlug: string, kind: SectionKind) {
    return request<AssessmentSectionStart>(
      `/portal/contests/${encodeURIComponent(contestIdOrSlug)}/sections/${encodeURIComponent(kind)}/start`,
      { method: "POST" }
    )
  },

  startQuestion(attemptId: string, itemType: "MCQ" | "PROBLEM", itemId: string) {
    return request<{
      itemType: "MCQ" | "PROBLEM"
      itemId: string
      timeLimitMinutes: number | null
      startedAt: string
      expiresAt: string | null
    }>(
      `/portal/contests/attempts/${encodeURIComponent(attemptId)}/questions/${itemType.toLowerCase()}/${encodeURIComponent(itemId)}/start`,
      { method: "POST" }
    )
  },

  answerSection(
    attemptId: string,
    data: { questionId: string; selectedOptionId: string | null; timeSpentSeconds?: number }
  ) {
    return request<{ questionId: string; selectedOptionId: string | null; saved: boolean }>(
      `/portal/contests/attempts/${encodeURIComponent(attemptId)}/answer`,
      { method: "POST", body: data }
    )
  },

  finishSection(attemptId: string) {
    return request<{
      attemptId: string
      status: string
      score: number
      totalQuestions?: number
      correctAnswers?: number
      wrongAnswers?: number
      unanswered?: number
    }>(`/portal/contests/attempts/${encodeURIComponent(attemptId)}/finish`, { method: "POST" })
  },

  register(contestId: string) {
    return request<unknown>(`/portal/contests/${contestId}/register`, { method: "POST" })
  },

  unregister(contestId: string) {
    return request<unknown>(`/portal/contests/${contestId}/register`, { method: "DELETE" })
  },

  finish(contestId: string) {
    return request<unknown>(`/portal/contests/${contestId}/finish`, { method: "POST" })
  },

  leaderboard(contestId: string, page = 1, limit = 100) {
    return request<{ leaderboard: ContestLeaderboardEntry[]; pagination: Pagination }>(
      `/portal/contests/${contestId}/leaderboard`,
      { query: { page, limit } }
    )
  },

  my() {
    return request<{ contests: (ContestListItem & { rank: number | null; score: number })[]; pagination: Pagination }>(
      "/portal/contests/my"
    )
  },
}

// ---------- Submissions ----------

export const submissionsApi = {
  create(data: { problemId: string; language: string; code: string; contestId?: string | null; attemptId?: string | null }) {
    return request<{ id: string; problemId: string; language: string; status: SubmissionStatus; createdAt: string }>(
      "/portal/submissions",
      { method: "POST", body: data }
    )
  },

  /**
   * Run code asynchronously: the POST returns a runId instantly (no gateway
   * timeout risk), then we poll until the verdict arrives. Callers still get
   * a plain RunResult — the polling is invisible to them.
   */
  async run(data: { language: string; code: string; stdin?: string }): Promise<RunResult> {
    const started = await request<RunResult & { status: string }>("/portal/submissions/run", {
      method: "POST",
      body: data,
    })

    // Backward compatibility: a synchronous backend returns the result directly.
    if (started.status !== "PENDING") return started

    const deadline = Date.now() + 120_000
    for (;;) {
      await new Promise((r) => setTimeout(r, 1200))
      const polled = await request<RunResult & { status: string }>(
        `/portal/submissions/run/${started.runId}`
      )
      if (polled.status !== "PENDING") return polled
      if (Date.now() > deadline) {
        return {
          ...polled,
          status: "FAILED",
          stderr: "Execution timed out waiting for a judge worker. Please try again.",
        } as RunResult
      }
    }
  },

  /**
   * Run code against ALL of a problem's visible sample cases (never hidden),
   * reporting per-case pass/fail. Same async runId + poll pattern as `run`.
   */
  async runSamples(data: { problemId: string; language: string; code: string }): Promise<SampleRunResult> {
    const started = await request<SampleRunResult & { status: string }>(
      "/portal/submissions/run-samples",
      { method: "POST", body: data }
    )

    if (started.status !== "PENDING") return started

    const deadline = Date.now() + 120_000
    for (;;) {
      await new Promise((r) => setTimeout(r, 1200))
      const polled = await request<SampleRunResult & { status: string }>(
        `/portal/submissions/run/${started.runId}`
      )
      if (polled.status !== "PENDING") return polled
      if (Date.now() > deadline) {
        return {
          ...polled,
          status: "FAILED",
          stderr: "Execution timed out waiting for a judge worker. Please try again.",
        } as SampleRunResult
      }
    }
  },

  byId(submissionId: string) {
    return request<SubmissionDetail>(`/portal/submissions/${submissionId}`)
  },

  my(params: {
    page?: number
    limit?: number
    problemId?: string
    contestId?: string
    status?: SubmissionStatus
    language?: string
  } = {}) {
    return request<{ submissions: SubmissionSummary[]; pagination: Pagination }>(
      "/portal/submissions/my",
      { query: params }
    )
  },

  /** Poll a submission until it leaves QUEUED/RUNNING (or times out). */
  async waitForVerdict(
    submissionId: string,
    { timeoutMs = 90_000, intervalMs = 1500 }: { timeoutMs?: number; intervalMs?: number } = {}
  ): Promise<SubmissionDetail> {
    const started = Date.now()
    // small initial delay so fast verdicts land on the first poll
    await new Promise((r) => setTimeout(r, 1000))
    for (;;) {
      const submission = await submissionsApi.byId(submissionId)
      if (submission.status !== "QUEUED" && submission.status !== "RUNNING") {
        return submission
      }
      if (Date.now() - started > timeoutMs) {
        return submission // still pending — caller shows "judging" state
      }
      await new Promise((r) => setTimeout(r, intervalMs))
    }
  },
}

// ---------- Assessment assistants ----------

export const aiApi = {
  session(params: { problemId: string; contestId?: string | null; attemptId?: string | null }) {
    return request<AiSession>("/portal/ai/session", { query: params })
  },

  clear(sessionId: string) {
    return request<void>("/portal/ai/session", { method: "DELETE", body: { sessionId } })
  },

  /**
   * Reads the backend's SSE stream without exposing provider credentials or
   * implementation details to the browser. The callback fires as soon as a
   * token arrives; the resolved value is emitted only after usage settlement.
   */
  async chat(
    data: {
      problemId: string
      contestId?: string | null
      attemptId?: string | null
      message: string
      currentCode?: string | null
      requestId?: string
    },
    options: { onDelta?: (delta: string) => void; signal?: AbortSignal } = {}
  ): Promise<AiChatDone> {
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "text/event-stream" }
    const token = getAuthToken()
    if (token) headers.Authorization = `Bearer ${token}`

    let response: Response
    try {
      response = await fetch(`${API_BASE}/portal/ai/chat`, {
        method: "POST",
        headers,
        body: JSON.stringify(data),
        signal: options.signal,
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err
      throw new ApiError(0, "Cannot reach the server. Check your connection and try again.")
    }

    if (!response.ok) {
      let payload: any = null
      try { payload = await response.json() } catch { /* non-JSON proxy error */ }
      throw new ApiError(response.status, payload?.message || payload?.error || `Request failed with status ${response.status}`, payload?.errors, payload?.data?.retryAfter)
    }
    if (!response.body) throw new ApiError(502, "The AI stream did not return a response body")

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    let done: AiChatDone | null = null

    const consumeEvent = (raw: string) => {
      let event = "message"
      const dataLines: string[] = []
      for (const line of raw.split(/\r?\n/)) {
        if (line.startsWith("event:")) event = line.slice(6).trim()
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart())
      }
      if (!dataLines.length) return
      let payload: any
      try { payload = JSON.parse(dataLines.join("\n")) } catch { return }
      if (event === "message") {
        if (typeof payload.delta === "string") options.onDelta?.(payload.delta)
      } else if (event === "done") {
        done = payload as AiChatDone
      } else if (event === "error") {
        throw new ApiError(502, payload?.error || "AI Assistant encountered an error")
      }
    }

    try {
      for (;;) {
        const chunk = await reader.read()
        buffer += decoder.decode(chunk.value || new Uint8Array(), { stream: !chunk.done })
        let boundary = buffer.indexOf("\n\n")
        while (boundary >= 0) {
          const event = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          consumeEvent(event)
          boundary = buffer.indexOf("\n\n")
        }
        if (chunk.done) break
      }
      if (buffer.trim()) consumeEvent(buffer)
    } finally {
      reader.releaseLock()
    }
    if (!done) throw new ApiError(502, "The AI stream ended before usage was settled")
    return done
  },
}

export const promptApi = {
  test(data: {
    problemId: string
    contestId?: string | null
    sectionId?: string | null
    attemptId?: string | null
    promptText: string
  }) {
    return request<PromptTestResult>("/portal/prompt/test", { method: "POST", body: data })
  },

  submit(data: {
    problemId: string
    contestId?: string | null
    sectionId?: string | null
    attemptId?: string | null
    promptText: string
    requestId?: string
  }) {
    return request<{
      jobId: string
      submissionId: string
      status: string
      submissionStatus: string
    }>("/portal/prompt/submit", { method: "POST", body: data })
  },

  status(jobId: string) {
    return request<PromptJobStatus>(`/portal/prompt/jobs/${encodeURIComponent(jobId)}`)
  },

  list(params: { problemId: string; contestId?: string | null }) {
    return request<PromptJobStatus[]>("/portal/prompt/submissions", { query: params })
  },
}

export const assessmentApi = {
  draft(params: { problemId: string; kind: "CODE" | "PROMPT"; contestId?: string | null; sectionId?: string | null; attemptId?: string | null }) {
    return request<{ draft: AssessmentDraft | null }>("/portal/assessment/drafts", { query: params })
  },

  saveDraft(data: { problemId: string; kind: "CODE" | "PROMPT"; contestId?: string | null; sectionId?: string | null; attemptId?: string | null; content: Record<string, unknown> }) {
    return request<{ draft: AssessmentDraft }>("/portal/assessment/drafts", { method: "PUT", body: data })
  },
}

// ---------- Users & leaderboard ----------

export const usersApi = {
  me() {
    return request<MyProfile>("/portal/users/me")
  },

  updateMe(data: { firstName?: string; lastName?: string; avatar?: string }) {
    return request<AuthUser>("/portal/users/me", { method: "PUT", body: data })
  },

  async myActivity(months = 12) {
    // Backend wraps this as { activity: [...] }, not a bare array.
    const result = await request<{ activity: ActivityDay[] }>("/portal/users/me/activity", {
      query: { months },
    })
    return result.activity
  },

  myRank() {
    return request<UserRank>("/portal/users/me/rank")
  },

  publicProfile(username: string) {
    return request<PublicProfile>(`/portal/users/${encodeURIComponent(username)}`)
  },
}

export const leaderboardApi = {
  global(params: { page?: number; limit?: number; timeframe?: "ALL_TIME" | "MONTHLY" | "WEEKLY" } = {}) {
    return request<{ leaderboard: GlobalLeaderboardEntry[]; pagination: Pagination }>(
      "/portal/leaderboard",
      { query: params }
    )
  },
}

// ---------- Contest sections ----------

/**
 * A contest may run any combination of these — all three, or just one. CODING
 * draws from the problem library; APTITUDE and TECHNICAL share the MCQ bank and
 * differ only in which categories they pull from.
 */
export type ContestSectionKind = "CODING" | "APTITUDE" | "TECHNICAL"

export const SECTION_KINDS: ContestSectionKind[] = ["CODING", "APTITUDE", "TECHNICAL"]

export const SECTION_LABELS: Record<ContestSectionKind, string> = {
  CODING: "Coding",
  APTITUDE: "Aptitude",
  TECHNICAL: "Technical",
}

export interface ContestSectionConfig {
  kind: ContestSectionKind
  title?: string
  instructions?: string | null
  orderIndex?: number
  /** null = bounded only by the contest clock. */
  durationMinutes?: number | null
  enabled?: boolean
  /**
   * How many of the section's questions each student sits. null = all of them.
   * Set it below the pool size and every student gets their own random draw,
   * frozen when they open the section so a refresh shows the same paper.
   */
  questionsToServe?: number | null
  /** Shuffle question order per student. A partial draw is always shuffled. */
  shuffleQuestions?: boolean
}

export interface McqOption {
  id: string
  optionKey: string
  optionText: string
  isCorrect?: boolean
  orderIndex: number
  imageMediaId?: string | null
  imageUrl?: string | null
}

export interface ContestSectionQuestion {
  questionId: string
  title: string
  questionText: string
  category: string
  difficulty: Difficulty
  marks: number
  negativeMarks: number
  orderIndex: number
  explanation?: string | null
  imageMediaId?: string | null
  options: McqOption[]
}

export interface ContestSectionProblem {
  problemId: string
  title: string
  slug: string
  difficulty: Difficulty
  points: number
  bonusPoints: number
  orderIndex: number
}

export interface ContestSection {
  id: string
  contestId: string
  kind: ContestSectionKind
  title: string
  instructions: string | null
  orderIndex: number
  durationMinutes: number | null
  totalMarks: number
  isEnabled: boolean
  problems: ContestSectionProblem[]
  questions: ContestSectionQuestion[]
}

export interface BulkRowError {
  row: number
  message: string
}

export interface BulkQuestionImportResult {
  sectionId: string
  imported: number
  attached: number
  totalMarks: number
  /** Rows that failed validation and were left out. */
  skipped: BulkRowError[]
}

export interface BulkQuestionPreview {
  valid: number
  errors: BulkRowError[]
  sample: { title: string; questionText: string; options: { optionText: string; isCorrect?: boolean }[] }[]
}

export interface AptitudeBankQuestion {
  id: string
  title: string
  questionText: string
  category: string
  difficulty: Difficulty
  points: number
  negativePoints: number
  options?: McqOption[]
}

// ---------- Sitting a multi-section contest ----------

export type SectionAttemptStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "TIMED_OUT"

export interface ExamSectionSummary {
  id: string
  kind: ContestSectionKind
  title: string
  instructions: string | null
  orderIndex: number
  durationMinutes: number | null
  totalMarks: number
  questionCount: number
  problemCount: number
  status: SectionAttemptStatus
  startedAt: string | null
  expiresAt: string | null
  score: number | null
}

export interface ExamPaper {
  contest: { id: string; title: string; slug: string; status: ContestStatus; startTime: string; endTime: string }
  sections: ExamSectionSummary[]
}

/** A question as the student sees it — no isCorrect on the options. */
export interface ExamQuestion {
  questionId: string
  title: string
  questionText: string
  category: string
  difficulty: Difficulty
  marks: number
  negativeMarks: number
  orderIndex: number
  imageMediaId: string | null
  options: { id: string; optionKey: string; optionText: string; imageMediaId?: string | null }[]
  selectedOptionId: string | null
}

export interface ExamSectionPaper {
  attemptId: string
  section: {
    id: string
    kind: ContestSectionKind
    title: string
    instructions: string | null
    durationMinutes: number | null
    totalMarks: number
  }
  status: SectionAttemptStatus
  startedAt: string
  expiresAt: string | null
  questions: ExamQuestion[]
}

export interface SectionResult {
  attemptId: string
  status: SectionAttemptStatus
  score: number
  totalQuestions: number
  correctAnswers: number
  wrongAnswers: number
  unanswered: number
}

export const examApi = {
  /** Every section of a contest with this student's progress. */
  paper(contestIdOrSlug: string) {
    return request<ExamPaper>(`/portal/contests/${contestIdOrSlug}/sections`)
  },

  /** Opens or resumes an MCQ section. Resuming never restarts the clock. */
  openSection(contestIdOrSlug: string, kind: ContestSectionKind) {
    return request<ExamSectionPaper>(`/portal/contests/${contestIdOrSlug}/sections/${kind}/start`, {
      method: "POST",
    })
  },

  /** Saves one answer. Pass null to clear it — clearing costs no negative marks. */
  answer(attemptId: string, questionId: string, selectedOptionId: string | null, timeSpentSeconds = 0) {
    return request<{ questionId: string; selectedOptionId: string | null; saved: boolean }>(
      `/portal/contests/attempts/${attemptId}/answer`,
      { method: "POST", body: { questionId, selectedOptionId, timeSpentSeconds } }
    )
  },

  finishSection(attemptId: string) {
    return request<SectionResult>(`/portal/contests/attempts/${attemptId}/finish`, { method: "POST" })
  },
}

// ---------- Contest result analysis ----------

export interface TopicStat {
  topic: string
  questionCount: number
  /** Students who were actually shown these questions (per-student draws). */
  servedTo: number
  answered: number
  correct: number
  wrong: number
  unanswered: number
  accuracy: number
}

export interface QuestionStat {
  questionId: string
  topic: string
  title: string
  questionText: string
  category: string
  difficulty: Difficulty
  marks: number
  servedTo: number
  answered: number
  correct: number
  wrong: number
  unanswered: number
  accuracy: number
  options: { optionKey: string; optionText: string; isCorrect: boolean; chosenBy: number }[]
}

export interface ProblemStat {
  problemId: string
  title: string
  slug: string
  difficulty: Difficulty
  topic: string
  points: number
  attemptedBy: number
  solvedBy: number
  totalSubmissions: number
  solveRate: number
  avgSubmissionsPerSolver: number
}

export interface SectionAnalysis {
  sectionId: string
  kind: ContestSectionKind
  title: string
  totalMarks: number
  studentsEntered: number
  studentsFinished: number
  completionRate: number
  avgScore: number
  maxScore: number
  minScore: number
  topics: TopicStat[]
  questions: QuestionStat[]
  problems: ProblemStat[]
}

export interface ContestAnalysis {
  contest: { id: string; title: string; slug: string; status: ContestStatus }
  sections: SectionAnalysis[]
  weakestTopics: (TopicStat & { section: ContestSectionKind })[]
}

export interface StudentResultRow {
  rank: number
  userId: string
  uid: string
  name: string
  email: string | null
  codingScore: number
  mcqScore: number
  totalScore: number
  isDisqualified: boolean
  sections: {
    kind: ContestSectionKind
    title: string
    score: number
    status: string
    correct: number
    wrong: number
    unanswered: number
    totalQuestions: number
    accuracy: number
  }[]
  topics: { section: string; topic: string; answered: number; correct: number; marks: number; accuracy: number }[]
  problems: { problemId: string; title: string; topic: string; solved: boolean; attempts: number; points: number }[]
}

// ---------- Admin (dashboard) ----------

export const adminApi = {
  async analytics() {
    const result = await request<AdminAnalytics>("/dashboard/analytics/dashboard")
    return {
      ...result,
      // dashboard analytics sends _count.submissions, not submissionCount
      popularProblems: result.popularProblems.map((p) => ({
        ...p,
        submissionCount: p.submissionCount ?? p._count?.submissions ?? 0,
      })),
    }
  },

  submissionStats(params: { startDate?: string; endDate?: string } = {}) {
    return request<{ total: number; byStatus: Record<string, number>; byLanguage: Record<string, number> }>(
      "/dashboard/analytics/submissions",
      { query: params }
    )
  },

  problemStats() {
    return request<{ byDifficulty: Record<string, number>; byTag: Record<string, number> }>(
      "/dashboard/analytics/problems"
    )
  },

  // Users
  async users(params: {
    page?: number
    limit?: number
    role?: UserRole
    isActive?: boolean
    search?: string
    sortBy?: string
    sortOrder?: "asc" | "desc"
  } = {}) {
    const result = await request<{
      users: AdminUser[]
      pagination?: Pagination
      total?: number
      page?: number
      totalPages?: number
    }>("/dashboard/users", { query: params })
    return {
      ...result,
      // dashboard users list sends _count.{submissions,contestParticipations}, not flat counts
      users: result.users.map((u) => ({
        ...u,
        submissionCount: u.submissionCount ?? u._count?.submissions ?? 0,
        contestCount: u.contestCount ?? u._count?.contestParticipations ?? 0,
      })),
    }
  },

  updateUserRole(userId: string, role: UserRole) {
    return request<AdminUser>(`/dashboard/users/${userId}/role`, { method: "PATCH", body: { role } })
  },

  activateUser(userId: string) {
    return request<void>(`/dashboard/users/${userId}/activate`, { method: "PATCH" })
  },

  deactivateUser(userId: string) {
    return request<void>(`/dashboard/users/${userId}/deactivate`, { method: "PATCH" })
  },

  deleteUser(userId: string) {
    return request<void>(`/dashboard/users/${userId}`, { method: "DELETE" })
  },

  resetPassword(userId: string, password: string) {
    return request<void>(`/dashboard/users/${userId}/password`, { method: "PATCH", body: { password } })
  },

  // Problems
  async problems(params: {
    page?: number
    limit?: number
    difficulty?: Difficulty
    search?: string
    isPublic?: boolean
    sortBy?: string
    sortOrder?: "asc" | "desc"
  } = {}) {
    const result = await request<{ problems: AdminProblem[]; pagination?: Pagination; total?: number }>(
      "/dashboard/problems",
      { query: params }
    )
    return {
      ...result,
      // dashboard problems list sends _count.submissions, not submissionCount
      problems: result.problems.map((p) => ({
        ...p,
        submissionCount: p.submissionCount ?? p._count?.submissions ?? 0,
      })),
    }
  },

  createProblem(data: {
    title: string
    slug: string
    difficulty: Difficulty
    tags: string[]
    statement: string
    inputFormat?: string
    outputFormat?: string
    constraints?: string
    examples?: ProblemExample[]
    hints?: string
    timeLimit?: number
    memoryLimit?: number
    isPublic?: boolean
    type?: ProblemType
    aiSubtype?: AiSubtype | null
    aiEnabled?: boolean
    aiTokenBudget?: number | null
    aiSystemPrompt?: string | null
    aiAllowedFullCode?: boolean
    starterCode?: string | Record<string, string> | null
  }) {
    return request<AdminProblem>("/dashboard/problems", { method: "POST", body: data })
  },

  problem(problemId: string, includeTestCases = false) {
    return request<AdminProblemDetail>(`/dashboard/problems/${problemId}`, {
      query: { includeTestCases },
    })
  },

  updateProblem(problemId: string, data: Record<string, unknown>) {
    return request<AdminProblem>(`/dashboard/problems/${problemId}`, { method: "PUT", body: data })
  },

  deleteProblem(problemId: string) {
    return request<void>(`/dashboard/problems/${problemId}`, { method: "DELETE" })
  },

  updateTestCase(
    testCaseId: string,
    data: Partial<{
      input: string
      expectedOutput: string
      isHidden: boolean
      points: number
      orderIndex: number
      explanation: string | null
      evaluatorType: AdminTestCase["evaluatorType"]
      evaluatorConfig: Record<string, unknown> | null
    }>
  ) {
    return request<AdminTestCase>(`/dashboard/problems/testcases/${testCaseId}`, {
      method: "PUT",
      body: data,
    })
  },

  deleteTestCase(testCaseId: string) {
    return request<void>(`/dashboard/problems/testcases/${testCaseId}`, { method: "DELETE" })
  },

  /** Import problems already converted to the normalized JSON format. */
  importProblems(problems: unknown[], publish = false) {
    return request<ImportResult>("/dashboard/problems/import", {
      method: "POST",
      body: { problems, publish },
    })
  },

  /** Fetch from the LeetCode/Codeforces bridge API (configured on the backend). */
  importFetch(source: "leetcode" | "codeforces", refs: string[], publish = false) {
    return request<ImportResult>("/dashboard/problems/import/fetch", {
      method: "POST",
      body: { source, refs, publish },
    })
  },

  addTestCase(
    problemId: string,
    data: {
      input: string
      expectedOutput: string
      isHidden: boolean
      points?: number
      orderIndex?: number
      explanation?: string | null
      evaluatorType?: AdminTestCase["evaluatorType"]
      evaluatorConfig?: Record<string, unknown> | null
    }
  ) {
    return request<AdminTestCase>(`/dashboard/problems/${problemId}/testcases`, {
      method: "POST",
      body: data,
    })
  },

  bulkAddTestCases(problemId: string, testCases: Partial<AdminTestCase>[]) {
    return request<{ created: number; testCases: AdminTestCase[] }>(`/dashboard/problems/${problemId}/testcases/bulk`, {
      method: "POST",
      body: { testCases },
    })
  },

  testCases(problemId: string) {
    return request<{ testCases: AdminTestCase[] }>(`/dashboard/problems/${problemId}/testcases`)
  },

  /**
   * Kick off a stress-test generator job: runs `generatorCode` (produces one
   * random input per seed) and `solutionCode` (computes the correct output)
   * through Judge0 `count` times, and inserts the resulting pairs as test
   * cases. Returns instantly with a jobId — poll with pollGenerateTestCases.
   */
  generateTestCases(problemId: string, data: GenerateTestCasesRequest) {
    return request<{ jobId: string; status: string }>(`/dashboard/problems/${problemId}/testcases/generate`, {
      method: "POST",
      body: data,
    })
  },

  /**
   * Solution-only generation: you provide ONLY a reference solution plus a
   * declarative input spec (no generator program). The backend synthesizes
   * random inputs from the spec, runs your solution to get expected outputs,
   * and inserts the pairs. Returns a jobId — poll with pollGenerateTestCases.
   */
  generateFromSolution(problemId: string, data: GenerateFromSolutionRequest) {
    return request<{ jobId: string; status: string }>(
      `/dashboard/problems/${problemId}/testcases/generate-from-solution`,
      { method: "POST", body: data }
    )
  },

  /** Generate ONE sample input from a spec so you can eyeball the format. */
  previewInputSpec(spec: { fields: InputSpecField[] }) {
    return request<{ input: string; bytes: number }>(`/dashboard/problems/testcases/spec-preview`, {
      method: "POST",
      body: { spec },
    })
  },

  pollGenerateTestCases(jobId: string) {
    return request<GenerateTestCasesJob>(`/dashboard/problems/testcases/generate/${jobId}`)
  },

  /** Downloads a ZIP of all of a problem's test cases (testcases/N.in + N.out). */
  async exportTestCasesZip(problemId: string) {
    const url = `${API_BASE}/dashboard/problems/${problemId}/testcases/export`
    const headers: Record<string, string> = {}
    if (authToken) headers["Authorization"] = `Bearer ${authToken}`

    const res = await fetch(url, { headers })
    if (!res.ok) throw new Error(`Export failed with status ${res.status}`)
    const blob = await res.blob()
    const downloadUrl = window.URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = downloadUrl
    a.download = `problem-${problemId}-testcases.zip`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.URL.revokeObjectURL(downloadUrl)
  },

  // Contests
  contests(params: {
    page?: number
    limit?: number
    status?: ContestStatus
    search?: string
    sortBy?: string
    sortOrder?: "asc" | "desc"
  } = {}) {
    return request<{ contests: (ContestListItem & { isPublic?: boolean })[]; pagination?: Pagination; total?: number }>(
      "/dashboard/contests",
      { query: params }
    )
  },

  createContest(data: {
    title: string
    slug: string
    description: string
    startTime: string
    endTime: string
    duration: number
    type?: ContestType
    rules?: string
    isPublic?: boolean
    maxParticipants?: number
  }) {
    return request<ContestListItem>("/dashboard/contests", { method: "POST", body: data })
  },

  contest(contestId: string) {
    return request<AdminContestDetail>(`/dashboard/contests/${contestId}`, { query: { includeDetails: "true" } })
  },

  updateContest(contestId: string, data: Record<string, unknown>) {
    return request<ContestListItem>(`/dashboard/contests/${contestId}`, { method: "PUT", body: data })
  },

  deleteContest(contestId: string) {
    return request<void>(`/dashboard/contests/${contestId}`, { method: "DELETE" })
  },

  addProblemToContest(
    contestId: string,
    data: {
      problemId: string
      points: number
      orderIndex: number
      bonusPoints?: number
      questionTimeLimitMinutes?: number | null
    }
  ) {
    return request<unknown>(`/dashboard/contests/${contestId}/problems`, { method: "POST", body: data })
  },

  contestSections(contestId: string) {
    return request<AdminAssessmentSection[]>(`/dashboard/contests/${contestId}/sections`)
  },

  configureSections(
    contestId: string,
    sections: Array<{
      kind: SectionKind
      title?: string
      instructions?: string | null
      orderIndex?: number
      durationMinutes?: number | null
      enabled?: boolean
      questionsToServe?: number | null
      shuffleQuestions?: boolean
      aiTokenBudget?: number | null
    }>,
    assessmentMode: AssessmentMode
  ) {
    return request<AdminAssessmentSection[]>(`/dashboard/contests/${contestId}/sections`, {
      method: "PUT",
      body: { sections, assessmentMode },
    })
  },

  setSectionProblems(
    contestId: string,
    kind: SectionKind,
    problems: Array<{
      problemId: string
      points: number
      bonusPoints?: number
      questionTimeLimitMinutes?: number | null
    }>
  ) {
    return request<{ sectionId: string; count: number; totalMarks: number }>(
      `/dashboard/contests/${contestId}/sections/${encodeURIComponent(kind)}/problems`,
      { method: "PUT", body: { problems } }
    )
  },

  setSectionQuestions(
    contestId: string,
    kind: SectionKind,
    questions: Array<{
      questionId: string
      marks?: number
      negativeMarks?: number
      questionTimeLimitMinutes?: number | null
    }>
  ) {
    return request<{ sectionId: string; count: number; totalMarks: number }>(
      `/dashboard/contests/${contestId}/sections/${encodeURIComponent(kind)}/questions`,
      { method: "PUT", body: { questions } }
    )
  },

  analysis(contestId: string) {
    return request<unknown>(`/dashboard/contests/${contestId}/analysis`)
  },

  aptitudeQuestions() {
    return request<AdminQuestionBankItem[]>("/dashboard/aptitude/questions")
  },

  removeProblemFromContest(contestId: string, problemId: string) {
    return request<unknown>(`/dashboard/contests/${contestId}/problems/${problemId}`, { method: "DELETE" })
  },

  // Contest sections (coding / aptitude / technical — each one optional)

  /** Declares which sections the contest runs. Omitted kinds are removed. */
  configureContestSections(contestId: string, sections: ContestSectionConfig[]) {
    return request<ContestSection[]>(`/dashboard/contests/${contestId}/sections`, {
      method: "PUT",
      body: { sections },
    })
  },

  /**
   * Creates MCQs and attaches them in one call — backs both bulk upload and
   * writing a single question. Pass CSV text as `csv`, or an array as
   * `questions`. `append` keeps whatever the section already had.
   */
  importSectionQuestions(
    contestId: string,
    kind: ContestSectionKind,
    payload: { csv: string } | { questions: unknown[] },
    opts: { append?: boolean; limit?: number } = {}
  ) {
    return request<BulkQuestionImportResult>(
      `/dashboard/contests/${contestId}/sections/${kind}/questions/import`,
      {
        method: "POST",
        body: payload,
        query: {
          append: opts.append ? "true" : undefined,
          // Draws this many at random from the upload instead of taking all of it.
          limit: opts.limit && opts.limit > 0 ? opts.limit : undefined,
        },
      }
    )
  },

  /** Dry run — validates an upload and reports bad rows without writing. */
  previewSectionImport(kind: ContestSectionKind, payload: { csv: string } | { questions: unknown[] }) {
    return request<BulkQuestionPreview>(`/dashboard/contests/sections/${kind}/questions/preview`, {
      method: "POST",
      body: payload,
    })
  },

  /**
   * Same dry run for a PDF. The bytes go up raw and the server extracts the
   * text, returning it as `extractedText` so the client can stage that instead
   * of the binary — one parser, on the server, for every upload format.
   */
  async previewSectionImportPdf(kind: ContestSectionKind, file: File) {
    const res = await fetch(`${API_BASE}/dashboard/contests/sections/${kind}/questions/preview`, {
      method: "POST",
      headers: {
        "Content-Type": "application/pdf",
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: await file.arrayBuffer(),
    })
    const payload = await res.json().catch(() => null)
    if (!res.ok) {
      throw new ApiError(res.status, payload?.message || `Request failed with status ${res.status}`)
    }
    return (payload?.data ?? payload) as BulkQuestionPreview & { extractedText?: string }
  },

  /** The shared MCQ bank, used to pick existing questions into a section. */
  aptitudeQuestionBank() {
    return request<AptitudeBankQuestion[]>("/dashboard/aptitude/questions")
  },

  // Result analysis

  /** Section -> topic -> question review for the whole cohort. */
  contestAnalysis(contestIdOrSlug: string) {
    return request<ContestAnalysis>(`/dashboard/contests/${contestIdOrSlug}/analysis`)
  },

  /** Per-student marks split by section and topic. */
  contestStudentBreakdown(contestIdOrSlug: string) {
    return request<{ contest: unknown; students: StudentResultRow[] }>(
      `/dashboard/contests/${contestIdOrSlug}/analysis/students`
    )
  },

  /**
   * Downloads the results CSV. Built server-side so the columns match the
   * sections and topics the contest actually has.
   */
  async downloadResultsCsv(contestIdOrSlug: string, filename?: string) {
    const res = await fetch(`${API_BASE}/dashboard/contests/${contestIdOrSlug}/results.csv`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    })
    if (!res.ok) throw new ApiError(res.status, `Export failed with status ${res.status}`)

    const blob = await res.blob()
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = filename || `${contestIdOrSlug}-results.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.URL.revokeObjectURL(url)
  },

  updateContestStatus(contestId: string, status: ContestStatus) {
    return request<{ id: string; status: ContestStatus }>(`/dashboard/contests/${contestId}/status`, {
      method: "PATCH",
      body: { status },
    })
  },

  async exportContestResults(contestId: string) {
    const url = `${API_BASE}/dashboard/contests/${contestId}/export`
    const headers: Record<string, string> = {}
    if (authToken) headers["Authorization"] = `Bearer ${authToken}`

    const res = await fetch(url, { headers })
    if (!res.ok) {
      throw new Error(`Export failed with status ${res.status}`)
    }
    const blob = await res.blob()
    const downloadUrl = window.URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = downloadUrl
    a.download = `contest-${contestId}-results.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.URL.revokeObjectURL(downloadUrl)
  },

  // Submissions
  submissions(params: {
    page?: number
    limit?: number
    problemId?: string
    contestId?: string
    userId?: string
    status?: SubmissionStatus
    language?: string
    startDate?: string
    endDate?: string
    sortBy?: string
    sortOrder?: "asc" | "desc"
  } = {}) {
    // Backend returns { submissions, total, page, totalPages } flat — not nested `pagination`.
    return request<{ submissions: AdminSubmissionListItem[]; total: number; page: number; totalPages: number }>(
      "/dashboard/submissions",
      { query: params }
    )
  },

  submission(submissionId: string) {
    return request<AdminSubmissionDetail>(`/dashboard/submissions/${submissionId}`)
  },

  deleteSubmission(submissionId: string) {
    return request<void>(`/dashboard/submissions/${submissionId}`, { method: "DELETE" })
  },

  rejudgeSubmission(submissionId: string) {
    return request<{ id: string; status: string }>(`/dashboard/submissions/${submissionId}/rejudge`, {
      method: "POST",
    })
  },

  // ---- Plagiarism (contest-wise, staff-triggered on-demand scans) ----

  plagiarismContests() {
    return request<{ contests: PlagiarismContestSummary[] }>("/dashboard/plagiarism/contests")
  },

  scanContestPlagiarism(contestId: string) {
    return request<{ jobId: string; status: string }>("/dashboard/plagiarism/scan", {
      method: "POST",
      body: { contestId },
    })
  },

  pollPlagiarismScan(jobId: string) {
    return request<PlagiarismScanJob>(`/dashboard/plagiarism/scan/${jobId}`)
  },

  plagiarismReports(contestId: string, params: { status?: string; search?: string } = {}) {
    return request<{ reports: PlagiarismReportRow[] }>(
      `/dashboard/plagiarism/contests/${contestId}/reports`,
      { query: params }
    )
  },

  plagiarismReport(reportId: string) {
    return request<PlagiarismReportDetail>(`/dashboard/plagiarism/reports/${reportId}`)
  },

  resolvePlagiarism(reportId: string, status: "CONFIRMED" | "DISMISSED" | "PENDING") {
    return request<{ id: string; status: string }>(`/dashboard/plagiarism/reports/${reportId}`, {
      method: "PATCH",
      body: { status },
    })
  },
}

// ---------- Colleges & students (staff CMS) ----------

export const collegesApi = {
  create(data: { name: string; code: string }) {
    return request<College>("/dashboard/colleges", { method: "POST", body: data })
  },

  createStaff(collegeId: string, data: any) {
    return request(`/dashboard/colleges/${collegeId}/staff`, { method: "POST", body: data })
  },

  list() {
    return request<{ colleges: College[] }>("/dashboard/colleges")
  },

  /** Bulk import students: one shared password, uid becomes the login id. */
  bulkStudents(data: {
    collegeId?: string
    password: string
    students: { uid: string; firstName?: string; lastName?: string; email?: string; phone?: string }[]
  }) {
    return request<BulkImportResult>("/dashboard/colleges/students/bulk", {
      method: "POST",
      body: data,
    })
  },

  students(params: { page?: number; limit?: number; collegeId?: string; search?: string } = {}) {
    return request<{ students: StudentRow[]; pagination: Pagination }>("/dashboard/colleges/students", {
      query: params,
    })
  },
}

// ---------- Formatting helpers ----------

export function formatRuntime(timeMs?: number | null): string {
  if (timeMs === undefined || timeMs === null) return "—"
  return `${Math.round(timeMs)} ms`
}

export function formatMemory(memoryKb?: number | null): string {
  if (memoryKb === undefined || memoryKb === null) return "—"
  if (memoryKb >= 1024) return `${(memoryKb / 1024).toFixed(1)} MB`
  return `${memoryKb} KB`
}

export function displayName(user: { firstName?: string | null; lastName?: string | null; username?: string }): string {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ")
  return name || user.username || "User"
}

// ---------- Media & Image Upload API ----------

export const mediaApi = {
  url(mediaId?: string | null): string {
    if (!mediaId) return ""
    if (mediaId.startsWith("http://") || mediaId.startsWith("https://") || mediaId.startsWith("/")) {
      return mediaId
    }
    return `${API_ORIGIN}/api/media/${mediaId}`
  },

  async fetchProtectedImage(mediaId: string): Promise<string> {
    const token = typeof window !== "undefined" ? localStorage.getItem("jwt_token") : ""

    const res = await fetch(`${API_ORIGIN}/api/media/${mediaId}`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })

    if (!res.ok) {
      throw new Error(`Failed to load protected image: HTTP ${res.status}`)
    }

    const blob = await res.blob()
    return URL.createObjectURL(blob)
  },
}

export const uploadApi = {
  async uploadAvatar(file: File) {
    const formData = new FormData()
    formData.append("file", file)
    const token = localStorage.getItem("jwt_token") || ""

    const res = await fetch(`${API_ORIGIN}/api/media/avatar`, {
      method: "POST",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: formData,
    })

    return (await res.json()) as {
      success: boolean
      data?: { mediaId: string; mimeType: string; size: number }
      error?: string
    }
  },

  async uploadProblemImage(file: File) {
    const formData = new FormData()
    formData.append("file", file)
    const token = localStorage.getItem("jwt_token") || ""

    const res = await fetch(`${API_ORIGIN}/api/media/problem-image`, {
      method: "POST",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: formData,
    })

    return (await res.json()) as {
      success: boolean
      data?: { mediaId: string; mimeType: string; size: number }
      error?: string
    }
  },
}

