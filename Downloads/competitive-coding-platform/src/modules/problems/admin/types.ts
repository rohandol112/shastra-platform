import type { AiSubtype, Difficulty, ProblemExample, ProblemType } from "@/modules/problems/types";

export interface AdminProblem {
  id: string;
  title: string;
  slug: string;
  difficulty: Difficulty;
  tags?: string[];
  type?: ProblemType;
  aiSubtype?: AiSubtype | null;
  aiEnabled?: boolean;
  aiTokenBudget?: number | null;
  aiAllowedFullCode?: boolean;
  starterCode?: string | Record<string, string> | null;
  questionTimeLimitMinutes?: number | null;
  isPublic: boolean;
  submissionCount?: number;
  createdAt: string;
  _count?: { submissions?: number; testCases?: number };
}

export interface AdminProblemDetail extends AdminProblem {
  statement: string;
  inputFormat: string | null;
  outputFormat: string | null;
  constraints: string | null;
  examples: ProblemExample[] | null;
  hints: string | null;
  timeLimit: number;
  memoryLimit: number;
  questionTimeLimitMinutes?: number | null;
  aiSystemPrompt?: string | null;
  testCases?: AdminTestCase[];
}

export interface ImportResult {
  imported: number;
  skipped: number;
  problems: { id: string; title: string; slug: string; testCases: number }[];
  errors: { title: string; reason: string }[];
}

export interface AdminTestCase {
  id: string;
  input: string;
  expectedOutput: string;
  isHidden: boolean;
  points: number;
  orderIndex: number;
  explanation?: string | null;
  evaluatorType?: "EXACT_MATCH" | "NORMALIZED_EXACT_MATCH" | "REGEX" | "JSON" | "NUMERIC";
  evaluatorConfig?: Record<string, unknown> | null;
}

export interface GenerateTestCasesRequest {
  generatorCode: string;
  generatorLanguage: string;
  solutionCode: string;
  solutionLanguage: string;
  count: number;
  isHidden: boolean;
  points: number;
}

export interface GenerateTestCasesJob {
  jobId?: string;
  status: "PENDING" | "COMPLETED" | "FAILED";
  progress?: { done: number; total: number } | null;
  created?: number;
  testCases?: AdminTestCase[];
  error?: string;
}

export type InputSpecField =
  | { kind: "int"; name?: string; min: string; max: string }
  | { kind: "ints"; count: string; min: string; max: string; layout: "lines" | "spaced" }
  | { kind: "string"; minLen: string; maxLen: string; alphabet: string };

export interface GenerateFromSolutionRequest {
  solutionCode: string;
  solutionLanguage: string;
  spec: { fields: InputSpecField[] };
  count: number;
  isHidden: boolean;
  points: number;
}
