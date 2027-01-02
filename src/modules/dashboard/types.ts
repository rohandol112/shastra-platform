export interface RecentSubmission {
  id: string;
  problemId: string;
  problemTitle: string;
  status: "ACCEPTED" | "WRONG_ANSWER" | "TIME_LIMIT" | "RUNTIME_ERROR" | "COMPILE_ERROR";
  language: string;
  runtime: string;
  memory: string;
  submittedAt: string;
}

export interface SkillTrack {
  id: string;
  name: string;
  icon: string;
  progress: number;
  totalProblems: number;
  solvedProblems: number;
  badge?: "gold" | "silver" | "bronze";
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  earnedAt: string;
  tier: "gold" | "silver" | "bronze";
}
