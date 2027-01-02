import type { AssessmentMode, ContestStatus, SectionKind } from "@/modules/contests/types";
import type { AiSubtype, Difficulty, ProblemType, SampleTestCase } from "@/modules/problems/types";

export interface AssessmentSectionSummary {
  id: string;
  kind: SectionKind;
  title: string;
  instructions?: string | null;
  orderIndex: number;
  durationMinutes?: number | null;
  totalMarks: number;
  questionCount: number;
  problemCount: number;
  status: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "TIMED_OUT";
  startedAt?: string | null;
  expiresAt?: string | null;
  score?: number | null;
}

export interface AssessmentPaper {
  contest: {
    id: string;
    title: string;
    slug: string;
    status: ContestStatus;
    startTime: string;
    endTime: string;
    duration: number;
    assessmentMode: AssessmentMode;
  };
  sections: AssessmentSectionSummary[];
}

export interface AssessmentQuestionOption {
  id: string;
  questionId: string;
  optionKey: string;
  optionText: string;
  orderIndex: number;
  imageMediaId?: string | null;
  imageUrl?: string | null;
}

export interface AssessmentQuestion {
  questionId: string;
  title: string;
  questionText: string;
  category?: string | null;
  difficulty?: string | null;
  marks: number;
  negativeMarks: number;
  orderIndex: number;
  questionTimeLimitMinutes?: number | null;
  options: AssessmentQuestionOption[];
  selectedOptionId?: string | null;
  imageMediaId?: string | null;
}

export interface AssessmentProblem {
  id: string;
  title: string;
  slug: string;
  difficulty: Difficulty;
  statement: string;
  constraints?: string | null;
  inputFormat?: string | null;
  outputFormat?: string | null;
  type: ProblemType;
  aiSubtype?: AiSubtype | null;
  aiEnabled?: boolean;
  aiTokenBudget?: number | null;
  starterCode?: string | Record<string, string> | null;
  aiAllowedFullCode?: boolean;
  questionTimeLimitMinutes?: number | null;
  points: number;
  bonusPoints: number;
  orderIndex: number;
  sampleTestCases: SampleTestCase[];
  userSubmission?: {
    id: string;
    status: string;
    score: number;
    submittedAt: string;
  } | null;
}

export interface AssessmentSectionStart {
  attemptId: string;
  section: {
    id: string;
    kind: SectionKind;
    title: string;
    instructions?: string | null;
    durationMinutes?: number | null;
    totalMarks: number;
    aiTokenBudget?: number | null;
  };
  status: AssessmentSectionSummary["status"];
  startedAt: string;
  expiresAt?: string | null;
  questions?: AssessmentQuestion[];
  problems?: AssessmentProblem[];
}

export interface AiMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
}

export interface AiSession {
  sessionId: string;
  tokensUsed: number;
  tokensReserved: number;
  tokenBudget: number;
  remainingTokens: number | null;
  availableTokens: number | null;
  freeTokens?: number | null;
  budgetEnforced: boolean;
  maxOutputTokens: number;
  contextTokenLimit: number;
  contextTokensUsed: number;
  activeModel?: string | null;
  messages: AiMessage[];
}

export interface AiChatDone {
  done: true;
  provider?: string;
  model?: string;
  tokensUsed: number;
  tokensReserved: number;
  tokenBudget: number;
  remainingTokens: number | null;
  availableTokens: number | null;
  freeTokens?: number | null;
  budgetEnforced: boolean;
  maxOutputTokens: number;
  contextTokenLimit: number;
  contextTokensUsed: number;
}

export interface PromptCaseResult {
  testCaseId?: string;
  index?: number;
  status: string;
  passed?: boolean;
  score?: number;
  isHidden?: boolean;
  output?: string | null;
  actualOutput?: string | null;
  expectedOutput?: string | null;
  input?: string | null;
  feedback?: string;
  hidden?: boolean;
  timeMs?: number;
  executionTimeMs?: number;
}

export interface PromptTestResult {
  problemId: string;
  runsRemaining: number;
  passedCount: number;
  totalCount: number;
  score?: number;
  aggregateStatus: string;
  cases: PromptCaseResult[];
}

export interface PromptJobStatus {
  jobId: string;
  submissionId: string;
  status: string;
  jobStatus: string;
  score: number | null;
  passedCount: number | null;
  totalCount: number | null;
  cases: PromptCaseResult[] | null;
  error: string | null;
  provider?: string | null;
  model?: string | null;
  configVersion?: string | null;
  createdAt?: string;
  completedAt?: string | null;
}

export interface AssessmentDraft {
  id: string;
  userId: string;
  contestId: string | null;
  sectionId: string | null;
  attemptId: string | null;
  problemId: string;
  kind: "CODE" | "PROMPT";
  content: Record<string, unknown>;
  version: number;
  updatedAt: string;
}
