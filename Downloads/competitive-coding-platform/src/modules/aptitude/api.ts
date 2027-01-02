import { request } from "@/lib/api";
import type {
  AdminAptitudeTest,
  AdminQuestionBankItem,
  AptitudeAnalysis,
  AptitudeBankQuestion,
  AptitudeQuestionPayload,
  AptitudeTest,
  AptitudeTestDetail,
  AptitudeTestPayload,
} from "@/modules/aptitude/types";

const PORTAL = "/portal/aptitude/tests";
const QUESTIONS = "/dashboard/aptitude/questions";
const TESTS = "/dashboard/aptitude/tests";

export const aptitudeApi = {
  tests: () => request<AptitudeTest[]>(PORTAL),
  test: (id: string) => request<AptitudeTestDetail>(`${PORTAL}/${id}`),
  analysis: (id: string) => request<AptitudeAnalysis>(`${PORTAL}/${id}/analysis`),
};

export const adminAptitudeApi = {
  aptitudeQuestions: () => request<AdminQuestionBankItem[]>(QUESTIONS),
  aptitudeQuestionBank: () => request<AptitudeBankQuestion[]>(QUESTIONS),
  tests: () => request<AdminAptitudeTest[]>(TESTS),

  saveQuestion(id: string | null, body: AptitudeQuestionPayload) {
    return id
      ? request<unknown>(`${QUESTIONS}/${id}`, { method: "PUT", body })
      : request<unknown>(QUESTIONS, { method: "POST", body });
  },

  deleteQuestion: (id: string) => request<unknown>(`${QUESTIONS}/${id}`, { method: "DELETE" }),

  saveTest(id: string | null, body: AptitudeTestPayload) {
    return id
      ? request<unknown>(`${TESTS}/${id}`, { method: "PUT", body })
      : request<unknown>(TESTS, { method: "POST", body });
  },

  publishTest: (id: string, isPublic: boolean) =>
    request<unknown>(`${TESTS}/${id}/publish`, { method: "PATCH", body: { isPublic } }),

  regradeTest: (id: string) =>
    request<{ regradedCount?: number } | null>(`${TESTS}/${id}/regrade`, { method: "POST" }),

  deleteTest: (id: string) => request<unknown>(`${TESTS}/${id}`, { method: "DELETE" }),
};
