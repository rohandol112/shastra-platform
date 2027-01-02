import { collegesApi } from "@/modules/colleges/api";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export function useColleges(enabled = true) {
  return useQuery({
    queryKey: ["colleges", "list"],
    queryFn: async () => (await collegesApi.list()).colleges,
    enabled,
    meta: { errorMessage: "Failed to load colleges" },
  });
}

export function useCreateCollege() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: collegesApi.create,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["colleges"] }),
  });
}

interface StudentListParams {
  page: number;
  limit: number;
  search?: string;
  collegeId?: string;
}

export function useStudents(params: StudentListParams, enabled: boolean) {
  return useQuery({
    queryKey: ["colleges", "students", params],
    queryFn: () => collegesApi.students(params),
    enabled,
    placeholderData: keepPreviousData,
    meta: { errorMessage: "Failed to load students" },
  });
}

export function useImportStudents() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: collegesApi.bulkStudents,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["colleges"] }),
  });
}
