import { adminContestsApi } from "@/modules/contests/admin/api";
import type { ContestStatus } from "@/modules/contests/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const ADMIN_CONTESTS_KEY = ["admin-contests"];

export function useAdminContests() {
  return useQuery({
    queryKey: [...ADMIN_CONTESTS_KEY, "list"],
    queryFn: async () => (await adminContestsApi.contests({ limit: 100 })).contests,
    meta: { errorMessage: "Failed to load contests" },
  });
}

export function useUpdateContestStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: ContestStatus }) =>
      adminContestsApi.updateContestStatus(id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADMIN_CONTESTS_KEY }),
  });
}

export function useDeleteContest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adminContestsApi.deleteContest,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADMIN_CONTESTS_KEY }),
  });
}

export function useContestAnalysis(contestId: string) {
  return useQuery({
    queryKey: [...ADMIN_CONTESTS_KEY, "analysis", contestId],
    queryFn: async () => {
      const [analysis, { students }] = await Promise.all([
        adminContestsApi.contestAnalysis(contestId),
        adminContestsApi.contestStudentBreakdown(contestId),
      ]);
      return { analysis, students };
    },
  });
}
