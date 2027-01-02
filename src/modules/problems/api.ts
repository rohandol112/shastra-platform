import { type Pagination, request } from "@/lib/api";
import type { Difficulty, ProblemDetail, ProblemListItem } from "@/modules/problems/types";

export const problemsApi = {
  list(
    params: {
      page?: number;
      limit?: number;
      difficulty?: Difficulty;
      tags?: string;
      search?: string;
      sortBy?: string;
      sortOrder?: "asc" | "desc";
    } = {},
  ) {
    return request<{ problems: ProblemListItem[]; pagination: Pagination }>("/portal/problems", {
      query: params,
    });
  },

  bySlug(slug: string) {
    return request<ProblemDetail>(`/portal/problems/${encodeURIComponent(slug)}`);
  },

  async tags() {
    const result = await request<{ tags: { tag: string; count: number }[] }>(
      "/portal/problems/tags",
    );
    return result.tags;
  },

  solved() {
    return request<{ count: number; problemIds: string[] }>("/portal/problems/solved");
  },
};
