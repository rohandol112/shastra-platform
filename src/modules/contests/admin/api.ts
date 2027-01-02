import { downloadFile, request, type Pagination } from "@/lib/api";
import type {
  AdminAssessmentSection,
  AdminContestDetail,
  BulkQuestionImportResult,
  BulkQuestionPreview,
  ContestAnalysis,
  ContestSection,
  ContestSectionConfig,
  StudentResultRow,
} from "@/modules/contests/admin/types";
import type {
  AssessmentMode,
  ContestListItem,
  ContestSectionKind,
  ContestStatus,
  ContestType,
  SectionKind,
} from "@/modules/contests/types";

export const adminContestsApi = {
  contests(
    params: {
      page?: number;
      limit?: number;
      status?: ContestStatus;
      search?: string;
      sortBy?: string;
      sortOrder?: "asc" | "desc";
    } = {},
  ) {
    return request<{
      contests: (ContestListItem & { isPublic?: boolean })[];
      pagination?: Pagination;
      total?: number;
    }>("/dashboard/contests", { query: params });
  },

  createContest(data: {
    title: string;
    slug: string;
    description: string;
    startTime: string;
    endTime: string;
    duration: number;
    type?: ContestType;
    rules?: string;
    isPublic?: boolean;
    maxParticipants?: number;
  }) {
    return request<ContestListItem>("/dashboard/contests", { method: "POST", body: data });
  },

  contest(contestId: string) {
    return request<AdminContestDetail>(`/dashboard/contests/${contestId}`, {
      query: { includeDetails: "true" },
    });
  },

  updateContest(contestId: string, data: Record<string, unknown>) {
    return request<ContestListItem>(`/dashboard/contests/${contestId}`, {
      method: "PUT",
      body: data,
    });
  },

  deleteContest(contestId: string) {
    return request<void>(`/dashboard/contests/${contestId}`, { method: "DELETE" });
  },

  addProblemToContest(
    contestId: string,
    data: {
      problemId: string;
      points: number;
      orderIndex: number;
      bonusPoints?: number;
      questionTimeLimitMinutes?: number | null;
    },
  ) {
    return request<unknown>(`/dashboard/contests/${contestId}/problems`, {
      method: "POST",
      body: data,
    });
  },

  contestSections(contestId: string) {
    return request<AdminAssessmentSection[]>(`/dashboard/contests/${contestId}/sections`);
  },

  configureSections(
    contestId: string,
    sections: Array<{
      kind: SectionKind;
      title?: string;
      instructions?: string | null;
      orderIndex?: number;
      durationMinutes?: number | null;
      enabled?: boolean;
      questionsToServe?: number | null;
      shuffleQuestions?: boolean;
      aiTokenBudget?: number | null;
    }>,
    assessmentMode: AssessmentMode,
  ) {
    return request<AdminAssessmentSection[]>(`/dashboard/contests/${contestId}/sections`, {
      method: "PUT",
      body: { sections, assessmentMode },
    });
  },

  setSectionProblems(
    contestId: string,
    kind: SectionKind,
    problems: Array<{
      problemId: string;
      points: number;
      bonusPoints?: number;
      questionTimeLimitMinutes?: number | null;
    }>,
  ) {
    return request<{ sectionId: string; count: number; totalMarks: number }>(
      `/dashboard/contests/${contestId}/sections/${encodeURIComponent(kind)}/problems`,
      { method: "PUT", body: { problems } },
    );
  },

  setSectionQuestions(
    contestId: string,
    kind: SectionKind,
    questions: Array<{
      questionId: string;
      marks?: number;
      negativeMarks?: number;
      questionTimeLimitMinutes?: number | null;
    }>,
  ) {
    return request<{ sectionId: string; count: number; totalMarks: number }>(
      `/dashboard/contests/${contestId}/sections/${encodeURIComponent(kind)}/questions`,
      { method: "PUT", body: { questions } },
    );
  },

  analysis(contestId: string) {
    return request<unknown>(`/dashboard/contests/${contestId}/analysis`);
  },

  removeProblemFromContest(contestId: string, problemId: string) {
    return request<unknown>(`/dashboard/contests/${contestId}/problems/${problemId}`, {
      method: "DELETE",
    });
  },

  configureContestSections(contestId: string, sections: ContestSectionConfig[]) {
    return request<ContestSection[]>(`/dashboard/contests/${contestId}/sections`, {
      method: "PUT",
      body: { sections },
    });
  },

  importSectionQuestions(
    contestId: string,
    kind: ContestSectionKind,
    payload: { csv: string } | { questions: unknown[] },
    opts: { append?: boolean; limit?: number } = {},
  ) {
    return request<BulkQuestionImportResult>(
      `/dashboard/contests/${contestId}/sections/${kind}/questions/import`,
      {
        method: "POST",
        body: payload,
        query: {
          append: opts.append ? "true" : undefined,

          limit: opts.limit && opts.limit > 0 ? opts.limit : undefined,
        },
      },
    );
  },

  previewSectionImport(
    kind: ContestSectionKind,
    payload: { csv: string } | { questions: unknown[] },
  ) {
    return request<BulkQuestionPreview>(`/dashboard/contests/sections/${kind}/questions/preview`, {
      method: "POST",
      body: payload,
    });
  },

  async previewSectionImportPdf(kind: ContestSectionKind, file: File) {
    return request<BulkQuestionPreview & { extractedText?: string }>(
      `/dashboard/contests/sections/${kind}/questions/preview`,
      {
        method: "POST",
        body: await file.arrayBuffer(),
        headers: { "Content-Type": "application/pdf" },
      },
    );
  },

  contestAnalysis(contestIdOrSlug: string) {
    return request<ContestAnalysis>(`/dashboard/contests/${contestIdOrSlug}/analysis`);
  },

  contestStudentBreakdown(contestIdOrSlug: string) {
    return request<{ contest: unknown; students: StudentResultRow[] }>(
      `/dashboard/contests/${contestIdOrSlug}/analysis/students`,
    );
  },

  downloadResultsCsv(contestIdOrSlug: string, filename?: string) {
    return downloadFile(
      `/dashboard/contests/${contestIdOrSlug}/results.csv`,
      filename || `${contestIdOrSlug}-results.csv`,
    );
  },

  updateContestStatus(contestId: string, status: ContestStatus) {
    return request<{ id: string; status: ContestStatus }>(
      `/dashboard/contests/${contestId}/status`,
      {
        method: "PATCH",
        body: { status },
      },
    );
  },

  exportContestResults(contestId: string) {
    return downloadFile(
      `/dashboard/contests/${contestId}/export`,
      `contest-${contestId}-results.csv`,
    );
  },
};
