import type { AssessmentQuestionOption } from "@/modules/assessment/types";
import type {
  AssessmentMode,
  ContestSectionKind,
  ContestStatus,
  ContestType,
  SectionKind,
} from "@/modules/contests/types";
import type { AiSubtype, Difficulty, ProblemType } from "@/modules/problems/types";

export interface AdminContestProblem {
  id: string;
  problemId: string;
  points: number;
  bonusPoints: number;
  orderIndex: number;
  questionTimeLimitMinutes?: number | null;
  problem: {
    id: string;
    title: string;
    slug: string;
    difficulty: Difficulty;
    timeLimit: number;
    memoryLimit: number;
    questionTimeLimitMinutes?: number | null;
  };
}

export interface AdminContestDetail {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  startTime: string;
  endTime: string;
  duration: number;
  type: ContestType;
  status: ContestStatus;
  rules?: string | null;
  prizes?: string | null;
  maxParticipants?: number | null;
  registrationDeadline?: string | null;
  isPublic: boolean;
  assessmentMode?: AssessmentMode;
  problems?: AdminContestProblem[];
}

export interface AdminAssessmentSection {
  id: string;
  contestId: string;
  kind: SectionKind;
  title: string;
  instructions?: string | null;
  orderIndex: number;
  durationMinutes?: number | null;
  isEnabled: boolean;
  questionsToServe?: number | null;
  shuffleQuestions?: boolean;
  aiTokenBudget?: number | null;
  totalMarks: number;
  problems: Array<{
    sectionId: string;
    problemId: string;
    title: string;
    slug: string;
    difficulty: Difficulty;
    type?: ProblemType;
    aiSubtype?: AiSubtype | null;
    points: number;
    bonusPoints: number;
    orderIndex: number;
    starterCode?: string | Record<string, string> | null;
    questionTimeLimitMinutes?: number | null;
    defaultQuestionTimeLimitMinutes?: number | null;
  }>;
  questions: Array<{
    sectionId: string;
    questionId: string;
    title: string;
    questionText: string;
    marks: number;
    negativeMarks: number;
    orderIndex: number;
    options: AssessmentQuestionOption[];
    questionTimeLimitMinutes?: number | null;
    defaultQuestionTimeLimitMinutes?: number | null;
  }>;
}

export interface ContestSectionConfig {
  kind: ContestSectionKind;
  title?: string;
  instructions?: string | null;
  orderIndex?: number;

  durationMinutes?: number | null;
  enabled?: boolean;

  questionsToServe?: number | null;

  shuffleQuestions?: boolean;
}

export interface McqOption {
  id: string;
  optionKey: string;
  optionText: string;
  isCorrect?: boolean;
  orderIndex: number;
  imageMediaId?: string | null;
  imageUrl?: string | null;
}

export interface ContestSectionQuestion {
  questionId: string;
  title: string;
  questionText: string;
  category: string;
  difficulty: Difficulty;
  marks: number;
  negativeMarks: number;
  orderIndex: number;
  explanation?: string | null;
  imageMediaId?: string | null;
  options: McqOption[];
}

export interface ContestSectionProblem {
  problemId: string;
  title: string;
  slug: string;
  difficulty: Difficulty;
  points: number;
  bonusPoints: number;
  orderIndex: number;
}

export interface ContestSection {
  id: string;
  contestId: string;
  kind: ContestSectionKind;
  title: string;
  instructions: string | null;
  orderIndex: number;
  durationMinutes: number | null;
  totalMarks: number;
  isEnabled: boolean;
  problems: ContestSectionProblem[];
  questions: ContestSectionQuestion[];
}

export interface BulkRowError {
  row: number;
  message: string;
}

export interface BulkQuestionImportResult {
  sectionId: string;
  imported: number;
  attached: number;
  totalMarks: number;

  skipped: BulkRowError[];
}

export interface BulkQuestionPreview {
  valid: number;
  errors: BulkRowError[];
  sample: {
    title: string;
    questionText: string;
    options: { optionText: string; isCorrect?: boolean }[];
  }[];
}

export interface TopicStat {
  topic: string;
  questionCount: number;

  servedTo: number;
  answered: number;
  correct: number;
  wrong: number;
  unanswered: number;
  accuracy: number;
}

export interface QuestionStat {
  questionId: string;
  topic: string;
  title: string;
  questionText: string;
  category: string;
  difficulty: Difficulty;
  marks: number;
  servedTo: number;
  answered: number;
  correct: number;
  wrong: number;
  unanswered: number;
  accuracy: number;
  options: { optionKey: string; optionText: string; isCorrect: boolean; chosenBy: number }[];
}

export interface ProblemStat {
  problemId: string;
  title: string;
  slug: string;
  difficulty: Difficulty;
  topic: string;
  points: number;
  attemptedBy: number;
  solvedBy: number;
  totalSubmissions: number;
  solveRate: number;
  avgSubmissionsPerSolver: number;
}

export interface SectionAnalysis {
  sectionId: string;
  kind: ContestSectionKind;
  title: string;
  totalMarks: number;
  studentsEntered: number;
  studentsFinished: number;
  completionRate: number;
  avgScore: number;
  maxScore: number;
  minScore: number;
  topics: TopicStat[];
  questions: QuestionStat[];
  problems: ProblemStat[];
}

export interface ContestAnalysis {
  contest: { id: string; title: string; slug: string; status: ContestStatus };
  sections: SectionAnalysis[];
  weakestTopics: (TopicStat & { section: ContestSectionKind })[];
}

export interface StudentResultRow {
  rank: number;
  userId: string;
  uid: string;
  name: string;
  email: string | null;
  codingScore: number;
  mcqScore: number;
  totalScore: number;
  isDisqualified: boolean;
  sections: {
    kind: ContestSectionKind;
    title: string;
    score: number;
    status: string;
    correct: number;
    wrong: number;
    unanswered: number;
    totalQuestions: number;
    accuracy: number;
  }[];
  topics: {
    section: string;
    topic: string;
    answered: number;
    correct: number;
    marks: number;
    accuracy: number;
  }[];
  problems: {
    problemId: string;
    title: string;
    topic: string;
    solved: boolean;
    attempts: number;
    points: number;
  }[];
}
