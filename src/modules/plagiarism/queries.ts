import { plagiarismApi } from "@/modules/plagiarism/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const PLAGIARISM_KEY = ["plagiarism"];

export function usePlagiarismContests() {
  return useQuery({
    queryKey: [...PLAGIARISM_KEY, "contests"],
    queryFn: async () => (await plagiarismApi.plagiarismContests()).contests,
    meta: { errorMessage: "Failed to load contests" },
  });
}

export function usePlagiarismReports(contestId: string, status?: string) {
  return useQuery({
    queryKey: [...PLAGIARISM_KEY, "reports", contestId, status],
    queryFn: async () => (await plagiarismApi.plagiarismReports(contestId, { status })).reports,
    meta: { errorMessage: "Failed to load reports" },
  });
}

export function usePlagiarismReport(reportId: string) {
  return useQuery({
    queryKey: [...PLAGIARISM_KEY, "report", reportId],
    queryFn: () => plagiarismApi.plagiarismReport(reportId),
    meta: { errorMessage: "Failed to load report" },
  });
}

export function useResolvePlagiarism() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: "CONFIRMED" | "DISMISSED" }) =>
      plagiarismApi.resolvePlagiarism(id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PLAGIARISM_KEY }),
  });
}

export function useRefreshPlagiarism() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: PLAGIARISM_KEY });
}
