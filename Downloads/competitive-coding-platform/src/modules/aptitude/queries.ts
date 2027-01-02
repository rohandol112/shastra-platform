import { adminAptitudeApi, aptitudeApi } from "@/modules/aptitude/api";
import type { AptitudeQuestionPayload, AptitudeTestPayload } from "@/modules/aptitude/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const ADMIN_KEY = ["admin-aptitude"];

export function useAptitudeTests() {
  return useQuery({ queryKey: ["aptitude", "tests"], queryFn: aptitudeApi.tests });
}

export function useAptitudeAnalysis(testId: string) {
  return useQuery({
    queryKey: ["aptitude", "analysis", testId],
    queryFn: () => aptitudeApi.analysis(testId),
  });
}

export function useAdminAptitudeQuestions() {
  return useQuery({
    queryKey: [...ADMIN_KEY, "questions"],
    queryFn: adminAptitudeApi.aptitudeQuestions,
    meta: { errorMessage: "Failed to load questions" },
  });
}

export function useAdminAptitudeTests() {
  return useQuery({
    queryKey: [...ADMIN_KEY, "tests"],
    queryFn: adminAptitudeApi.tests,
    meta: { errorMessage: "Failed to load assessments" },
  });
}

function useAdminAptitudeMutation<TVariables, TData>(
  mutationFn: (variables: TVariables) => Promise<TData>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_KEY });
      void queryClient.invalidateQueries({ queryKey: ["aptitude"] });
    },
  });
}

export function useSaveAptitudeQuestion() {
  return useAdminAptitudeMutation(
    ({ id, payload }: { id: string | null; payload: AptitudeQuestionPayload }) =>
      adminAptitudeApi.saveQuestion(id, payload),
  );
}

export function useDeleteAptitudeQuestion() {
  return useAdminAptitudeMutation(adminAptitudeApi.deleteQuestion);
}

export function useSaveAptitudeTest() {
  return useAdminAptitudeMutation(
    ({ id, payload }: { id: string | null; payload: AptitudeTestPayload }) =>
      adminAptitudeApi.saveTest(id, payload),
  );
}

export function usePublishAptitudeTest() {
  return useAdminAptitudeMutation(({ id, isPublic }: { id: string; isPublic: boolean }) =>
    adminAptitudeApi.publishTest(id, isPublic),
  );
}

export function useRegradeAptitudeTest() {
  return useAdminAptitudeMutation(adminAptitudeApi.regradeTest);
}

export function useDeleteAptitudeTest() {
  return useAdminAptitudeMutation(adminAptitudeApi.deleteTest);
}
