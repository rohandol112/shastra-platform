import { request } from "@/lib/api";
import type {
  PlagiarismContestSummary,
  PlagiarismReportDetail,
  PlagiarismReportRow,
  PlagiarismScanJob,
} from "@/modules/plagiarism/types";

export const plagiarismApi = {
  plagiarismContests() {
    return request<{ contests: PlagiarismContestSummary[] }>("/dashboard/plagiarism/contests");
  },

  scanContestPlagiarism(contestId: string) {
    return request<{ jobId: string; status: string }>("/dashboard/plagiarism/scan", {
      method: "POST",
      body: { contestId },
    });
  },

  pollPlagiarismScan(jobId: string) {
    return request<PlagiarismScanJob>(`/dashboard/plagiarism/scan/${jobId}`);
  },

  plagiarismReports(contestId: string, params: { status?: string; search?: string } = {}) {
    return request<{ reports: PlagiarismReportRow[] }>(
      `/dashboard/plagiarism/contests/${contestId}/reports`,
      { query: params },
    );
  },

  plagiarismReport(reportId: string) {
    return request<PlagiarismReportDetail>(`/dashboard/plagiarism/reports/${reportId}`);
  },

  resolvePlagiarism(reportId: string, status: "CONFIRMED" | "DISMISSED" | "PENDING") {
    return request<{ id: string; status: string }>(`/dashboard/plagiarism/reports/${reportId}`, {
      method: "PATCH",
      body: { status },
    });
  },
};
