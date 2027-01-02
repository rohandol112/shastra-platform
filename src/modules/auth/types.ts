export type UserRole =
  "USER" | "ADMIN" | "MODERATOR" | "COLLEGE_ADMIN" | "TEACHER" | "PROBLEM_SETTER";

export interface AuthUser {
  id: string;
  username: string;
  email: string | null;
  phone?: string | null;
  firstName: string | null;
  lastName: string | null;
  avatar?: string | null;
  role: UserRole;
  gender?: string | null;
  collegeName?: string | null;
  isActive?: boolean;
  isVerified?: boolean;
  createdAt?: string;
  collegeId?: string | null;
  uid?: string | null;
}
