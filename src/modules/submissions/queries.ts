import { adminSubmissionsApi, submissionsApi } from "@/modules/submissions/api";
import type { SubmissionStatus } from "@/modules/submissions/types";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const ADMIN_SUBMISSIONS_KEY = ["admin-submissions"];

export function useMySubmissions(page: number) {
  return useQuery({
    queryKey: ["me", "submissions", page],
    queryFn: () => submissionsApi.my({ page, limit: 20 }),
    placeholderData: keepPreviousData,
  });
}

export function useAdminSubmissions(params: { page: number; status?: SubmissionStatus }) {
  return useQuery({
    queryKey: [...ADMIN_SUBMISSIONS_KEY, "list", params],
    queryFn: () => adminSubmissionsApi.submissions({ ...params, limit: 30 }),
    placeholderData: keepPreviousData,
    meta: { errorMessage: "Failed to load submissions" },
  });
}

export function useAdminSubmission(id: string) {
  return useQuery({
    queryKey: [...ADMIN_SUBMISSIONS_KEY, "detail", id],
    queryFn: () => adminSubmissionsApi.submission(id),
  });
}

export function useRejudgeSubmission() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adminSubmissionsApi.rejudgeSubmission,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADMIN_SUBMISSIONS_KEY }),
  });
}

export function useDeleteSubmission() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adminSubmissionsApi.deleteSubmission,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: [...ADMIN_SUBMISSIONS_KEY, "list"] }),
  });
}
