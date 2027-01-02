import type { Difficulty } from "@/modules/problems/types";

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
  | "FAILED";

export interface SubmissionSummary {
  id: string;
  status: SubmissionStatus;
  language: string;
  time?: number | null;
  memory?: number | null;
  score?: number | null;
  createdAt: string;
  judgedAt?: string | null;
  problem?: { id: string; title: string; slug: string; difficulty?: Difficulty };
}

export interface SubmissionDetail extends SubmissionSummary {
  userId: string;
  problemId: string;
  contestId?: string | null;
  code?: string;
  stdout?: string | null;
  stderr?: string | null;
  compileOutput?: string | null;
  testCaseResults?: { testCaseId: string; status: string; time?: number; memory?: number }[] | null;
  isOwner?: boolean;
  contest?: { id: string; title: string; slug: string } | null;
}

export interface RunResult {
  runId: string;
  status: string;
  language: string;
  time: number;
  memory: number;
  stdout: string | null;
  stderr: string | null;
  compilationError: string | null;
}

export interface SampleCaseResult {
  index: number;
  input: string;
  expectedOutput: string;
  actualOutput: string | null;
  status: string;
  time: number;
  memory: number;
}

export interface SampleRunResult {
  runId: string;
  kind: "samples";
  status: string;
  cases: SampleCaseResult[];
  passed: number;
  total: number;
  compileOutput?: string | null;
  stderr?: string | null;
}

export interface AdminSubmissionUser {
  id: string;
  email: string | null;
  username: string;
  firstName: string | null;
  lastName: string | null;
}

export interface AdminSubmissionProblem {
  id: string;
  title: string;
  slug: string;
  difficulty: Difficulty;
  timeLimit?: number;
  memoryLimit?: number;
}

export interface TestCaseResult {
  testCaseId: string;
  status: string;
  time: number;
  memory: number;
  points: number;
}

export interface AdminSubmissionListItem {
  id: string;
  userId: string;
  problemId: string;
  contestId: string | null;
  language: string;
  status: SubmissionStatus;
  score: number | null;
  time: number | null;
  memory: number | null;
  createdAt: string;
  judgedAt: string | null;
  user: AdminSubmissionUser;
  problem: AdminSubmissionProblem;
}

export interface AdminSubmissionDetail extends AdminSubmissionListItem {
  code: string;
  stdout: string | null;
  stderr: string | null;
  compileOutput: string | null;
  testCaseResults: TestCaseResult[] | null;
}
