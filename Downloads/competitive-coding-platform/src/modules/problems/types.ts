export type Difficulty = "EASY" | "MEDIUM" | "HARD";

export type ProblemType = "STANDARD" | "AI_ASSISTED" | "PROMPT_ENGINEERING";

export type AiSubtype = "DEBUGGING" | "FEATURE_DEVELOPMENT";

export interface ProblemListItem {
  id: string;
  title: string;
  slug: string;
  difficulty: Difficulty;
  tags: string[];
  timeLimit: number;
  memoryLimit: number;
  createdAt: string;
  totalSubmissions: number;
  acceptedCount: number;
  acceptanceRate: number;
  isSolved?: boolean;
}

export interface SampleTestCase {
  id: string;
  input: string;
  expectedOutput: string;
  explanation?: string | null;
  orderIndex: number;
}

export interface ProblemExample {
  input: string;
  output: string;
  explanation?: string;
}

export interface ProblemDetail {
  id: string;
  title: string;
  slug: string;
  difficulty: Difficulty;
  tags: string[];
  statement: string;
  inputFormat?: string | null;
  outputFormat?: string | null;
  constraints?: string | null;
  examples?: ProblemExample[] | null;
  hints?: string | null;
  timeLimit: number;
  memoryLimit: number;
  sampleTestCases: SampleTestCase[];
  hasEditorial: boolean;
  hintsAvailable: number;
  totalSubmissions: number;
  acceptedCount: number;
  acceptanceRate: number;
  userSolved: boolean;
  userAttempts: number;
  type?: ProblemType;
  aiSubtype?: AiSubtype | null;
  aiEnabled?: boolean;
  aiTokenBudget?: number | null;
  starterCode?: string | Record<string, string> | null;
  aiAllowedFullCode?: boolean;
}
