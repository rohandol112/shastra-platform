import { apiClient } from "@/lib/api";
import { analyticsApi } from "@/modules/admin-dashboard/api";
import { useQuery } from "@tanstack/react-query";

export function useAdminAnalytics(enabled: boolean) {
  return useQuery({
    queryKey: ["admin-analytics"],
    queryFn: analyticsApi.analytics,
    enabled,
  });
}

export function useServiceHealth(path: "/health" | "/health/ready") {
  const { data, isError } = useQuery({
    queryKey: ["service-health", path],
    queryFn: async () => {
      await apiClient.get(path);
      return true;
    },
    retry: false,
    staleTime: 0,
  });
  return isError ? false : (data ?? null);
}
