import { type Pagination, request } from "@/lib/api";
import type { AuthUser, UserRole } from "@/modules/auth/types";
import type {
  ActivityDay,
  AdminUser,
  GlobalLeaderboardEntry,
  MyProfile,
  PublicProfile,
  UserRank,
} from "@/modules/users/types";

export const usersApi = {
  me() {
    return request<MyProfile>("/portal/users/me");
  },

  updateMe(data: { firstName?: string; lastName?: string; avatar?: string }) {
    return request<AuthUser>("/portal/users/me", { method: "PUT", body: data });
  },

  async myActivity(months = 12) {
    const result = await request<{ activity: ActivityDay[] }>("/portal/users/me/activity", {
      query: { months },
    });
    return result.activity;
  },

  myRank() {
    return request<UserRank>("/portal/users/me/rank");
  },

  publicProfile(username: string) {
    return request<PublicProfile>(`/portal/users/${encodeURIComponent(username)}`);
  },
};

export const leaderboardApi = {
  global(
    params: { page?: number; limit?: number; timeframe?: "ALL_TIME" | "MONTHLY" | "WEEKLY" } = {},
  ) {
    return request<{ leaderboard: GlobalLeaderboardEntry[]; pagination: Pagination }>(
      "/portal/leaderboard",
      { query: params },
    );
  },
};

export const adminUsersApi = {
  async users(
    params: {
      page?: number;
      limit?: number;
      role?: UserRole;
      isActive?: boolean;
      search?: string;
      sortBy?: string;
      sortOrder?: "asc" | "desc";
    } = {},
  ) {
    const result = await request<{
      users: AdminUser[];
      pagination?: Pagination;
      total?: number;
      page?: number;
      totalPages?: number;
    }>("/dashboard/users", { query: params });
    return {
      ...result,

      users: result.users.map((u) => ({
        ...u,
        submissionCount: u.submissionCount ?? u._count?.submissions ?? 0,
        contestCount: u.contestCount ?? u._count?.contestParticipations ?? 0,
      })),
    };
  },

  updateUserRole(userId: string, role: UserRole) {
    return request<AdminUser>(`/dashboard/users/${userId}/role`, {
      method: "PATCH",
      body: { role },
    });
  },

  activateUser(userId: string) {
    return request<void>(`/dashboard/users/${userId}/activate`, { method: "PATCH" });
  },

  deactivateUser(userId: string) {
    return request<void>(`/dashboard/users/${userId}/deactivate`, { method: "PATCH" });
  },

  deleteUser(userId: string) {
    return request<void>(`/dashboard/users/${userId}`, { method: "DELETE" });
  },

  resetPassword(userId: string, password: string) {
    return request<void>(`/dashboard/users/${userId}/password`, {
      method: "PATCH",
      body: { password },
    });
  },
};
