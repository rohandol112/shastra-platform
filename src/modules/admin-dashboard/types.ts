export interface AdminAnalytics {
  users: { total: number; active: number };
  problems: { total: number; published: number };
  contests: { total: number; active: number };
  submissions: { total: number; today: number };
  recentUsers: { id: string; username: string; email: string; createdAt: string }[];
  popularProblems: {
    id: string;
    title: string;
    slug: string;
    submissionCount: number;
    _count?: { submissions?: number };
  }[];
  upcomingContests: { id: string; title: string; startTime: string }[];
}
