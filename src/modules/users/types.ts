import type { AuthUser, UserRole } from "@/modules/auth/types";
import type { LeaderboardUser } from "@/modules/contests/types";
import type { Difficulty } from "@/modules/problems/types";
import type { SubmissionStatus, SubmissionSummary } from "@/modules/submissions/types";

export interface GlobalLeaderboardEntry {
  rank: number;
  user: LeaderboardUser;
  problemsSolved: number;
  totalScore: number;
  contestsParticipated: number;
}

export interface MyStatistics {
  totalSubmissions: number;
  acceptedSubmissions: number;
  problemsSolved: number;
  contestsParticipated: number;
  acceptanceRate: number;
}

export interface MyProfile extends AuthUser {
  statistics: MyStatistics;
  recentSubmissions: SubmissionSummary[];
}

export interface ActivityDay {
  date: string;
  submissions: number;
  accepted: number;
}

export interface UserRank {
  globalRank: number | null;
  totalUsers: number;
  score: number;
  problemsSolved: number;
  percentile: number;
}

export interface PublicProfile {
  username: string;
  firstName: string | null;
  lastName: string | null;
  avatar?: string | null;
  memberSince: string;
  statistics: {
    problemsSolved: number;
    totalSubmissions: number;
    contestsParticipated: number;
    easyProblems: number;
    mediumProblems: number;
    hardProblems: number;
  };
  recentSubmissions: {
    problemTitle: string;
    problemSlug: string;
    difficulty: Difficulty;
    status: SubmissionStatus;
    language: string;
    createdAt: string;
  }[];
}

export interface AdminUser {
  id: string;
  email: string | null;
  username: string;
  firstName: string | null;
  lastName: string | null;
  phone?: string | null;
  role: UserRole;
  isActive: boolean;
  isVerified: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  submissionCount?: number;
  contestCount?: number;

  _count?: { submissions?: number; contestParticipations?: number };
}
