import { adminProblemsApi } from "@/modules/problems/admin/api";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const ADMIN_PROBLEMS_KEY = ["admin-problems"];

export function useAdminProblems(search: string) {
  return useQuery({
    queryKey: [...ADMIN_PROBLEMS_KEY, search],
    queryFn: async () => (await adminProblemsApi.problems({ limit: 100, search })).problems,
    placeholderData: keepPreviousData,
    staleTime: 0,
    meta: { errorMessage: "Failed to load problems" },
  });
}

export function useRefreshAdminProblems() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ADMIN_PROBLEMS_KEY });
}

export function useDeleteProblem() {
  return useMutation({
    mutationFn: adminProblemsApi.deleteProblem,
    onSuccess: useRefreshAdminProblems(),
  });
}

export function useTogglePublishProblem() {
  return useMutation({
    mutationFn: ({ id, isPublic }: { id: string; isPublic: boolean }) =>
      adminProblemsApi.updateProblem(id, { isPublic }),
    onSuccess: useRefreshAdminProblems(),
  });
}
