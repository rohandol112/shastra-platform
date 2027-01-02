import { request } from "@/lib/api";
import type { AdminAnalytics } from "@/modules/admin-dashboard/types";

export const analyticsApi = {
  async analytics() {
    const result = await request<AdminAnalytics>("/dashboard/analytics/dashboard");
    return {
      ...result,

      popularProblems: result.popularProblems.map((p) => ({
        ...p,
        submissionCount: p.submissionCount ?? p._count?.submissions ?? 0,
      })),
    };
  },

  submissionStats(params: { startDate?: string; endDate?: string } = {}) {
    return request<{
      total: number;
      byStatus: Record<string, number>;
      byLanguage: Record<string, number>;
    }>("/dashboard/analytics/submissions", { query: params });
  },

  problemStats() {
    return request<{ byDifficulty: Record<string, number>; byTag: Record<string, number> }>(
      "/dashboard/analytics/problems",
    );
  },
};
