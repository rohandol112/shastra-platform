import { contestsApi, examApi } from "@/modules/contests/api";
import { useQuery } from "@tanstack/react-query";

export function useExamPaper(slug: string) {
  return useQuery({
    queryKey: ["contests", "paper", slug],
    queryFn: () => examApi.paper(slug),
    staleTime: 0,
    gcTime: 0,
  });
}

export function useDashboardContests() {
  return useQuery({
    queryKey: ["contests", "dashboard"],
    queryFn: async () =>
      (await contestsApi.list({ limit: 20, sortBy: "startTime", sortOrder: "asc" })).contests,
  });
}
