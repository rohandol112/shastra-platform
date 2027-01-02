import type { AssessmentQuestionOption } from "@/modules/assessment/types";
import type { McqOption } from "@/modules/contests/admin/types";
import type { Difficulty } from "@/modules/problems/types";

export interface AdminQuestionBankItem {
  id: string;
  title: string;
  questionText: string;
  category?: string | null;
  difficulty?: string | null;
  points?: number;
  negativePoints?: number;
  marks?: number;
  negativeMarks?: number;
  questionTimeLimitMinutes?: number | null;
  explanation?: string | null;
  imageMediaId?: string | null;
  imageUrl?: string | null;
  createdAt?: string;
  options?: Array<AssessmentQuestionOption & { isCorrect?: boolean }>;
}

export interface AptitudeBankQuestion {
  id: string;
  title: string;
  questionText: string;
  category: string;
  difficulty: Difficulty;
  points: number;
  negativePoints: number;
  options?: McqOption[];
}

export interface AptitudeTest {
  id: string;
  title: string;
  slug: string;
  description: string;
  durationMinutes: number;
  totalMarks: number;
  isPublic: boolean;
  status: string;
  createdAt: string;
}

export interface AptitudeExamOption {
  id: string;
  optionKey: string;
  optionText: string;
  imageMediaId?: string | null;
  imageUrl?: string | null;
}

export interface AptitudeExamQuestion {
  id: string;
  title: string;
  questionText: string;
  latexEquation?: string;
  imageMediaId?: string | null;
  imageUrl?: string | null;
  imageCaption?: string;
  category: string;
  difficulty: string;
  points: number;
  negativePoints: number;
  explanation?: string | null;
  options?: Array<AptitudeExamOption & { isCorrect?: boolean }>;
  _correctOptionId?: string;
  _explanation?: string;
}

export interface AptitudeTestDetail extends AptitudeTest {
  questions?: AptitudeExamQuestion[];
}

export interface AptitudeAnalysisOption extends AptitudeExamOption {
  isCorrect: boolean;
  orderIndex: number;
}

export interface AptitudeAnalysisQuestion {
  id: string;
  title: string;
  questionText: string;
  category: string;
  difficulty: string;
  points: number;
  negativePoints: number;
  explanation: string | null;
  imageMediaId: string | null;
  options: AptitudeAnalysisOption[];
  selectedOptionId: string | null;
  isCorrect: boolean | null;
  marksAwarded: number;
}

export interface AptitudeAnalysis {
  test: {
    id: string;
    title: string;
    slug: string;
    totalMarks: number;
    durationMinutes: number;
  };
  attempt: {
    id: string;
    score: number;
    correctAnswers: number;
    wrongAnswers: number;
    unanswered: number;
    totalQuestions: number;
    completedAt: string;
    createdAt: string;
  };
  questions: AptitudeAnalysisQuestion[];
}

export interface AdminAptitudeTest extends AptitudeTest {
  allowRetake?: boolean;
  maxAttempts?: number;
  questionIds?: string[];
  questions?: Array<{ id: string; questionId?: string }>;
}

export interface AptitudeQuestionPayload {
  title: string;
  questionText: string;
  category: string;
  difficulty: string;
  points: number;
  negativePoints: number;
  explanation: string;
  imageMediaId: string | null;
  imageUrl: string;
  options: Array<{
    optionKey: string;
    optionText: string;
    isCorrect: boolean;
    orderIndex: number;
    imageMediaId: string | null;
  }>;
}

export interface AptitudeTestPayload {
  title: string;
  slug: string;
  description: string;
  durationMinutes: number;
  isPublic: boolean;
  allowRetake: boolean;
  maxAttempts: number;
  questionIds: string[];
}
