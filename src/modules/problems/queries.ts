import { problemsApi } from "@/modules/problems/api";
import type { ProblemFilters } from "@/modules/problems/useProblemStore";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

const PAGE_SIZE = 50;

export function useProblems({ search, difficulty, tag, page }: ProblemFilters) {
  return useQuery({
    queryKey: ["problems", "list", { search, difficulty, tag, page }],
    queryFn: () =>
      problemsApi.list({
        page,
        limit: PAGE_SIZE,
        search,
        difficulty: difficulty === "ALL" ? undefined : difficulty,
        tags: tag === "ALL" ? undefined : tag,
      }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

export function useProblemTags() {
  return useQuery({
    queryKey: ["problems", "tags"],
    queryFn: problemsApi.tags,
    staleTime: 5 * 60_000,
  });
}

export function useDashboardProblems() {
  return useQuery({
    queryKey: ["problems", "dashboard"],
    queryFn: async () => (await problemsApi.list({ limit: 100 })).problems,
    staleTime: 0,
  });
}
