import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface AptitudeResult {
  score: number;
  correct: number;
  wrong: number;
  unanswered: number;
  completedAt: string;
}

interface AptitudeState {
  // Answers keyed by `${testId}:${questionId}` -> optionId
  answers: Record<string, string>;
  // Review status keyed by `${testId}:${questionId}` -> boolean
  markedForReview: Record<string, boolean>;
  // Timer seconds left keyed by testId
  timers: Record<string, number>;
  // Completed test results keyed by testId
  results: Record<string, AptitudeResult>;

  // Actions
  selectOption: (testId: string, questionId: string, optionId: string) => void;
  clearChoice: (testId: string, questionId: string) => void;
  toggleReview: (testId: string, questionId: string) => void;
  updateTimer: (testId: string, seconds: number) => void;
  saveResult: (testId: string, result: AptitudeResult) => void;
  getAnswer: (testId: string, questionId: string) => string | undefined;
  isReviewed: (testId: string, questionId: string) => boolean;
  clearTestState: (testId: string) => void;
}

export const useAptitudeStore = create<AptitudeState>()(
  persist(
    (set, get) => ({
      answers: {},
      markedForReview: {},
      timers: {},
      results: {},

      selectOption: (testId, questionId, optionId) => {
        const key = `${testId}:${questionId}`;
        set((state) => ({
          answers: { ...state.answers, [key]: optionId },
        }));
      },

      clearChoice: (testId, questionId) => {
        const key = `${testId}:${questionId}`;
        set((state) => {
          const next = { ...state.answers };
          delete next[key];
          return { answers: next };
        });
      },

      toggleReview: (testId, questionId) => {
        const key = `${testId}:${questionId}`;
        set((state) => ({
          markedForReview: {
            ...state.markedForReview,
            [key]: !state.markedForReview[key],
          },
        }));
      },

      updateTimer: (testId, seconds) => {
        set((state) => ({
          timers: { ...state.timers, [testId]: seconds },
        }));
      },

      saveResult: (testId, result) => {
        set((state) => ({
          results: { ...state.results, [testId]: result },
        }));
      },

      getAnswer: (testId, questionId) => {
        const key = `${testId}:${questionId}`;
        return get().answers[key];
      },

      isReviewed: (testId, questionId) => {
        const key = `${testId}:${questionId}`;
        return Boolean(get().markedForReview[key]);
      },

      clearTestState: (testId) => {
        set((state) => {
          const newAnswers = { ...state.answers };
          const newReviews = { ...state.markedForReview };
          const newTimers = { ...state.timers };
          const newResults = { ...state.results };

          Object.keys(newAnswers).forEach((k) => {
            if (k.startsWith(`${testId}:`)) delete newAnswers[k];
          });
          Object.keys(newReviews).forEach((k) => {
            if (k.startsWith(`${testId}:`)) delete newReviews[k];
          });
          delete newTimers[testId];
          delete newResults[testId];

          return {
            answers: newAnswers,
            markedForReview: newReviews,
            timers: newTimers,
            results: newResults,
          };
        });
      },
    }),
    {
      name: "shastra-aptitude-store",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
