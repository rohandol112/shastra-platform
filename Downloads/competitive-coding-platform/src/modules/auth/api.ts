import { request } from "@/lib/api";
import type { AuthUser } from "@/modules/auth/types";

export const authApi = {
  register(data: {
    email: string;
    password: string;
    confirmPassword: string;
    firstName: string;
    lastName: string;
    username?: string;
    phone?: string;
  }) {
    return request<{ user: AuthUser; token: string }>("/portal/auth/jwt/register", {
      method: "POST",
      body: data,
    });
  },

  login(identifier: string, password: string) {
    return request<{ user: AuthUser; token: string }>("/portal/auth/jwt/login", {
      method: "POST",
      body: { identifier, password },
    });
  },

  profile() {
    return request<AuthUser>("/portal/auth/jwt/profile");
  },

  changePassword(oldPassword: string, newPassword: string, confirmNewPassword: string) {
    return request<void>("/portal/auth/jwt/change-password", {
      method: "PUT",
      body: { oldPassword, newPassword, confirmNewPassword },
    });
  },
};
