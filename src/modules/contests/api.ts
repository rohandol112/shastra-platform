import { type Pagination, request } from "@/lib/api";
import type { AssessmentPaper, AssessmentSectionStart } from "@/modules/assessment/types";
import type {
  ContestDetail,
  ContestLeaderboardEntry,
  ContestListItem,
  ContestSectionKind,
  ContestStatus,
  ContestType,
  ExamPaper,
  ExamSectionPaper,
  SectionKind,
  SectionResult,
} from "@/modules/contests/types";

export const contestsApi = {
  list(
    params: {
      page?: number;
      limit?: number;
      status?: ContestStatus;
      type?: ContestType;
      search?: string;
      sortBy?: string;
      sortOrder?: "asc" | "desc";
    } = {},
  ) {
    return request<{ contests: ContestListItem[]; pagination: Pagination }>("/portal/contests", {
      query: params,
    });
  },

  bySlug(slug: string) {
    return request<ContestDetail>(`/portal/contests/${encodeURIComponent(slug)}`);
  },

  paper(contestIdOrSlug: string) {
    return request<AssessmentPaper>(
      `/portal/contests/${encodeURIComponent(contestIdOrSlug)}/sections`,
    );
  },

  startSection(contestIdOrSlug: string, kind: SectionKind) {
    return request<AssessmentSectionStart>(
      `/portal/contests/${encodeURIComponent(contestIdOrSlug)}/sections/${encodeURIComponent(kind)}/start`,
      { method: "POST" },
    );
  },

  startQuestion(attemptId: string, itemType: "MCQ" | "PROBLEM", itemId: string) {
    return request<{
      itemType: "MCQ" | "PROBLEM";
      itemId: string;
      timeLimitMinutes: number | null;
      startedAt: string;
      expiresAt: string | null;
    }>(
      `/portal/contests/attempts/${encodeURIComponent(attemptId)}/questions/${itemType.toLowerCase()}/${encodeURIComponent(itemId)}/start`,
      { method: "POST" },
    );
  },

  answerSection(
    attemptId: string,
    data: { questionId: string; selectedOptionId: string | null; timeSpentSeconds?: number },
  ) {
    return request<{ questionId: string; selectedOptionId: string | null; saved: boolean }>(
      `/portal/contests/attempts/${encodeURIComponent(attemptId)}/answer`,
      { method: "POST", body: data },
    );
  },

  finishSection(attemptId: string) {
    return request<{
      attemptId: string;
      status: string;
      score: number;
      totalQuestions?: number;
      correctAnswers?: number;
      wrongAnswers?: number;
      unanswered?: number;
    }>(`/portal/contests/attempts/${encodeURIComponent(attemptId)}/finish`, { method: "POST" });
  },

  register(contestId: string) {
    return request<unknown>(`/portal/contests/${contestId}/register`, { method: "POST" });
  },

  unregister(contestId: string) {
    return request<unknown>(`/portal/contests/${contestId}/register`, { method: "DELETE" });
  },

  finish(contestId: string) {
    return request<unknown>(`/portal/contests/${contestId}/finish`, { method: "POST" });
  },

  leaderboard(contestId: string, page = 1, limit = 100) {
    return request<{ leaderboard: ContestLeaderboardEntry[]; pagination: Pagination }>(
      `/portal/contests/${contestId}/leaderboard`,
      { query: { page, limit } },
    );
  },

  my() {
    return request<{
      contests: (ContestListItem & { rank: number | null; score: number })[];
      pagination: Pagination;
    }>("/portal/contests/my");
  },
};

export const examApi = {
  paper(contestIdOrSlug: string) {
    return request<ExamPaper>(`/portal/contests/${contestIdOrSlug}/sections`);
  },

  openSection(contestIdOrSlug: string, kind: ContestSectionKind) {
    return request<ExamSectionPaper>(`/portal/contests/${contestIdOrSlug}/sections/${kind}/start`, {
      method: "POST",
    });
  },

  answer(
    attemptId: string,
    questionId: string,
    selectedOptionId: string | null,
    timeSpentSeconds = 0,
  ) {
    return request<{ questionId: string; selectedOptionId: string | null; saved: boolean }>(
      `/portal/contests/attempts/${attemptId}/answer`,
      { method: "POST", body: { questionId, selectedOptionId, timeSpentSeconds } },
    );
  },

  finishSection(attemptId: string) {
    return request<SectionResult>(`/portal/contests/attempts/${attemptId}/finish`, {
      method: "POST",
    });
  },
};
