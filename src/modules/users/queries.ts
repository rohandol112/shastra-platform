import { adminUsersApi, usersApi } from "@/modules/users/api";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";

const ACTIVITY_MONTHS = 12;

export function useMyProfile() {
  return useQuery({ queryKey: ["me", "profile"], queryFn: usersApi.me });
}

export function useMyActivity() {
  return useQuery({
    queryKey: ["me", "activity", ACTIVITY_MONTHS],
    queryFn: () => usersApi.myActivity(ACTIVITY_MONTHS),
  });
}

export function useMyRank() {
  return useQuery({ queryKey: ["me", "rank"], queryFn: usersApi.myRank });
}

export function useAdminUsers(search: string) {
  return useQuery({
    queryKey: ["admin-users", search],
    queryFn: () => adminUsersApi.users({ limit: 100, search }),
    placeholderData: keepPreviousData,
    meta: { errorMessage: "Failed to load users" },
  });
}

export function useRefreshAdminUsers() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["admin-users"] });
}
