import type { Difficulty } from "@/modules/problems/types";

export type ContestStatus = "DRAFT" | "SCHEDULED" | "RUNNING" | "ENDED" | "CANCELLED";

export type ContestType = "PUBLIC" | "PRIVATE" | "COLLEGE";

export type SectionKind =
  "CODING" | "APTITUDE" | "TECHNICAL" | "AI_ASSISTED_CODE" | "PROMPT_ENGINEERING";

export type AssessmentMode = "LEGACY" | "FLEXIBLE" | "SEQUENTIAL";

export interface ContestListItem {
  id: string;
  title: string;
  slug: string;
  description: string;
  startTime: string;
  endTime: string;
  duration: number;
  type: ContestType;
  status: ContestStatus;
  maxParticipants?: number | null;
  registrationDeadline?: string | null;
  participantCount: number;
  problemCount: number;
  assessmentMode?: AssessmentMode;
}

export interface ContestProblemItem {
  problemId: string;
  title: string;
  slug: string;
  difficulty: Difficulty;
  points: number;
  bonusPoints: number;
  orderIndex: number;
  timeLimit: number;
  memoryLimit: number;
  questionTimeLimitMinutes?: number | null;
  solvedCount: number;
}

export interface ContestDetail extends ContestListItem {
  rules?: string | null;
  prizes?: string | null;
  problems: ContestProblemItem[];
  isRegistered: boolean;
  isFinished: boolean;
  userRank: number | null;
  userScore: number;
}

export interface LeaderboardUser {
  id: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  avatar?: string | null;
}

export interface ContestLeaderboardEntry {
  rank: number;
  user: LeaderboardUser;
  score: number;
  penalty: number;
  problemsSolved: number;
  lastSubmissionAt: string | null;
}

export type ContestSectionKind = "CODING" | "APTITUDE" | "TECHNICAL";

export const SECTION_KINDS: ContestSectionKind[] = ["CODING", "APTITUDE", "TECHNICAL"];

export const SECTION_LABELS: Record<ContestSectionKind, string> = {
  CODING: "Coding",
  APTITUDE: "Aptitude",
  TECHNICAL: "Technical",
};

export type SectionAttemptStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "TIMED_OUT";

export interface ExamSectionSummary {
  id: string;
  kind: ContestSectionKind;
  title: string;
  instructions: string | null;
  orderIndex: number;
  durationMinutes: number | null;
  totalMarks: number;
  questionCount: number;
  problemCount: number;
  status: SectionAttemptStatus;
  startedAt: string | null;
  expiresAt: string | null;
  score: number | null;
}

export interface ExamPaper {
  contest: {
    id: string;
    title: string;
    slug: string;
    status: ContestStatus;
    startTime: string;
    endTime: string;
  };
  sections: ExamSectionSummary[];
}

export interface ExamQuestion {
  questionId: string;
  title: string;
  questionText: string;
  category: string;
  difficulty: Difficulty;
  marks: number;
  negativeMarks: number;
  orderIndex: number;
  imageMediaId: string | null;
  options: { id: string; optionKey: string; optionText: string; imageMediaId?: string | null }[];
  selectedOptionId: string | null;
}

export interface ExamSectionPaper {
  attemptId: string;
  section: {
    id: string;
    kind: ContestSectionKind;
    title: string;
    instructions: string | null;
    durationMinutes: number | null;
    totalMarks: number;
  };
  status: SectionAttemptStatus;
  startedAt: string;
  expiresAt: string | null;
  questions: ExamQuestion[];
}

export interface SectionResult {
  attemptId: string;
  status: SectionAttemptStatus;
  score: number;
  totalQuestions: number;
  correctAnswers: number;
  wrongAnswers: number;
  unanswered: number;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  score: number;
  problemsSolved: number;
  totalTime: string;
}
