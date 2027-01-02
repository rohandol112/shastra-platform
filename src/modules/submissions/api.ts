import { type Pagination, request } from "@/lib/api";
import type {
  AdminSubmissionDetail,
  AdminSubmissionListItem,
  RunResult,
  SampleRunResult,
  SubmissionDetail,
  SubmissionStatus,
  SubmissionSummary,
} from "@/modules/submissions/types";

export const submissionsApi = {
  create(data: {
    problemId: string;
    language: string;
    code: string;
    contestId?: string | null;
    attemptId?: string | null;
  }) {
    return request<{
      id: string;
      problemId: string;
      language: string;
      status: SubmissionStatus;
      createdAt: string;
    }>("/portal/submissions", { method: "POST", body: data });
  },

  async run(data: { language: string; code: string; stdin?: string }): Promise<RunResult> {
    const started = await request<RunResult & { status: string }>("/portal/submissions/run", {
      method: "POST",
      body: data,
    });

    if (started.status !== "PENDING") return started;

    const deadline = Date.now() + 120_000;
    for (;;) {
      await new Promise((r) => setTimeout(r, 1200));
      const polled = await request<RunResult & { status: string }>(
        `/portal/submissions/run/${started.runId}`,
      );
      if (polled.status !== "PENDING") return polled;
      if (Date.now() > deadline) {
        return {
          ...polled,
          status: "FAILED",
          stderr: "Execution timed out waiting for a judge worker. Please try again.",
        } as RunResult;
      }
    }
  },

  async runSamples(data: {
    problemId: string;
    language: string;
    code: string;
  }): Promise<SampleRunResult> {
    const started = await request<SampleRunResult & { status: string }>(
      "/portal/submissions/run-samples",
      { method: "POST", body: data },
    );

    if (started.status !== "PENDING") return started;

    const deadline = Date.now() + 120_000;
    for (;;) {
      await new Promise((r) => setTimeout(r, 1200));
      const polled = await request<SampleRunResult & { status: string }>(
        `/portal/submissions/run/${started.runId}`,
      );
      if (polled.status !== "PENDING") return polled;
      if (Date.now() > deadline) {
        return {
          ...polled,
          status: "FAILED",
          stderr: "Execution timed out waiting for a judge worker. Please try again.",
        } as SampleRunResult;
      }
    }
  },

  byId(submissionId: string) {
    return request<SubmissionDetail>(`/portal/submissions/${submissionId}`);
  },

  my(
    params: {
      page?: number;
      limit?: number;
      problemId?: string;
      contestId?: string;
      status?: SubmissionStatus;
      language?: string;
    } = {},
  ) {
    return request<{ submissions: SubmissionSummary[]; pagination: Pagination }>(
      "/portal/submissions/my",
      { query: params },
    );
  },

  async waitForVerdict(
    submissionId: string,
    { timeoutMs = 90_000, intervalMs = 1500 }: { timeoutMs?: number; intervalMs?: number } = {},
  ): Promise<SubmissionDetail> {
    const started = Date.now();

    await new Promise((r) => setTimeout(r, 1000));
    for (;;) {
      const submission = await submissionsApi.byId(submissionId);
      if (submission.status !== "QUEUED" && submission.status !== "RUNNING") {
        return submission;
      }
      if (Date.now() - started > timeoutMs) {
        return submission;
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  },
};

export const adminSubmissionsApi = {
  submissions(
    params: {
      page?: number;
      limit?: number;
      problemId?: string;
      contestId?: string;
      userId?: string;
      status?: SubmissionStatus;
      language?: string;
      startDate?: string;
      endDate?: string;
      sortBy?: string;
      sortOrder?: "asc" | "desc";
    } = {},
  ) {
    return request<{
      submissions: AdminSubmissionListItem[];
      total: number;
      page: number;
      totalPages: number;
    }>("/dashboard/submissions", { query: params });
  },

  submission(submissionId: string) {
    return request<AdminSubmissionDetail>(`/dashboard/submissions/${submissionId}`);
  },

  deleteSubmission(submissionId: string) {
    return request<void>(`/dashboard/submissions/${submissionId}`, { method: "DELETE" });
  },

  rejudgeSubmission(submissionId: string) {
    return request<{ id: string; status: string }>(
      `/dashboard/submissions/${submissionId}/rejudge`,
      {
        method: "POST",
      },
    );
  },
};
