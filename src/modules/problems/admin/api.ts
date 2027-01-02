import { downloadFile, request, type Pagination } from "@/lib/api";
import type {
  AdminProblem,
  AdminProblemDetail,
  AdminTestCase,
  GenerateFromSolutionRequest,
  GenerateTestCasesJob,
  GenerateTestCasesRequest,
  ImportResult,
  InputSpecField,
} from "@/modules/problems/admin/types";
import type { AiSubtype, Difficulty, ProblemExample, ProblemType } from "@/modules/problems/types";

export const adminProblemsApi = {
  async problems(
    params: {
      page?: number;
      limit?: number;
      difficulty?: Difficulty;
      search?: string;
      isPublic?: boolean;
      sortBy?: string;
      sortOrder?: "asc" | "desc";
    } = {},
  ) {
    const result = await request<{
      problems: AdminProblem[];
      pagination?: Pagination;
      total?: number;
    }>("/dashboard/problems", { query: params });
    return {
      ...result,

      problems: result.problems.map((p) => ({
        ...p,
        submissionCount: p.submissionCount ?? p._count?.submissions ?? 0,
      })),
    };
  },

  createProblem(data: {
    title: string;
    slug: string;
    difficulty: Difficulty;
    tags: string[];
    statement: string;
    inputFormat?: string;
    outputFormat?: string;
    constraints?: string;
    examples?: ProblemExample[];
    hints?: string;
    timeLimit?: number;
    memoryLimit?: number;
    isPublic?: boolean;
    type?: ProblemType;
    aiSubtype?: AiSubtype | null;
    aiEnabled?: boolean;
    aiTokenBudget?: number | null;
    aiSystemPrompt?: string | null;
    aiAllowedFullCode?: boolean;
    starterCode?: string | Record<string, string> | null;
  }) {
    return request<AdminProblem>("/dashboard/problems", { method: "POST", body: data });
  },

  problem(problemId: string, includeTestCases = false) {
    return request<AdminProblemDetail>(`/dashboard/problems/${problemId}`, {
      query: { includeTestCases },
    });
  },

  updateProblem(problemId: string, data: Record<string, unknown>) {
    return request<AdminProblem>(`/dashboard/problems/${problemId}`, { method: "PUT", body: data });
  },

  deleteProblem(problemId: string) {
    return request<void>(`/dashboard/problems/${problemId}`, { method: "DELETE" });
  },

  updateTestCase(
    testCaseId: string,
    data: Partial<{
      input: string;
      expectedOutput: string;
      isHidden: boolean;
      points: number;
      orderIndex: number;
      explanation: string | null;
      evaluatorType: AdminTestCase["evaluatorType"];
      evaluatorConfig: Record<string, unknown> | null;
    }>,
  ) {
    return request<AdminTestCase>(`/dashboard/problems/testcases/${testCaseId}`, {
      method: "PUT",
      body: data,
    });
  },

  deleteTestCase(testCaseId: string) {
    return request<void>(`/dashboard/problems/testcases/${testCaseId}`, { method: "DELETE" });
  },

  importProblems(problems: unknown[], publish = false) {
    return request<ImportResult>("/dashboard/problems/import", {
      method: "POST",
      body: { problems, publish },
    });
  },

  importFetch(source: "leetcode" | "codeforces", refs: string[], publish = false) {
    return request<ImportResult>("/dashboard/problems/import/fetch", {
      method: "POST",
      body: { source, refs, publish },
    });
  },

  addTestCase(
    problemId: string,
    data: {
      input: string;
      expectedOutput: string;
      isHidden: boolean;
      points?: number;
      orderIndex?: number;
      explanation?: string | null;
      evaluatorType?: AdminTestCase["evaluatorType"];
      evaluatorConfig?: Record<string, unknown> | null;
    },
  ) {
    return request<AdminTestCase>(`/dashboard/problems/${problemId}/testcases`, {
      method: "POST",
      body: data,
    });
  },

  bulkAddTestCases(problemId: string, testCases: Partial<AdminTestCase>[]) {
    return request<{ created: number; testCases: AdminTestCase[] }>(
      `/dashboard/problems/${problemId}/testcases/bulk`,
      {
        method: "POST",
        body: { testCases },
      },
    );
  },

  testCases(problemId: string) {
    return request<{ testCases: AdminTestCase[] }>(`/dashboard/problems/${problemId}/testcases`);
  },

  generateTestCases(problemId: string, data: GenerateTestCasesRequest) {
    return request<{ jobId: string; status: string }>(
      `/dashboard/problems/${problemId}/testcases/generate`,
      {
        method: "POST",
        body: data,
      },
    );
  },

  generateFromSolution(problemId: string, data: GenerateFromSolutionRequest) {
    return request<{ jobId: string; status: string }>(
      `/dashboard/problems/${problemId}/testcases/generate-from-solution`,
      { method: "POST", body: data },
    );
  },

  previewInputSpec(spec: { fields: InputSpecField[] }) {
    return request<{ input: string; bytes: number }>(`/dashboard/problems/testcases/spec-preview`, {
      method: "POST",
      body: { spec },
    });
  },

  pollGenerateTestCases(jobId: string) {
    return request<GenerateTestCasesJob>(`/dashboard/problems/testcases/generate/${jobId}`);
  },

  exportTestCasesZip(problemId: string) {
    return downloadFile(
      `/dashboard/problems/${problemId}/testcases/export`,
      `problem-${problemId}-testcases.zip`,
    );
  },
};
