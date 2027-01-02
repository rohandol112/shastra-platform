import { problemsApi } from "@/modules/problems/api";
import type { Difficulty, ProblemDetail } from "@/modules/problems/types";
import { create } from "zustand";

export interface ProblemFilters {
  search: string;
  difficulty: Difficulty | "ALL";
  tag: string;
  page: number;
}

interface ProblemState {
  filters: ProblemFilters;
  detail: ProblemDetail | null;
  detailSlug: string | null;
  detailLoading: boolean;
  detailError: string | null;

  setFilters: (filters: Partial<ProblemFilters>) => void;
  fetchProblem: (slug: string) => Promise<void>;
}

export const useProblemStore = create<ProblemState>((set, get) => ({
  filters: { search: "", difficulty: "ALL", tag: "ALL", page: 1 },
  detail: null,
  detailSlug: null,
  detailLoading: false,
  detailError: null,

  setFilters(filters) {
    set((state) => ({
      filters: {
        ...state.filters,
        ...filters,
        // reset to first page whenever a filter other than page changes
        page: filters.page ?? 1,
      },
    }));
  },

  async fetchProblem(slug) {
    set({ detailLoading: true, detailError: null, detailSlug: slug });
    try {
      const detail = await problemsApi.bySlug(slug);
      if (get().detailSlug !== slug) return;
      set({ detail, detailLoading: false });
    } catch (err) {
      if (get().detailSlug !== slug) return;
      set({
        detail: null,
        detailLoading: false,
        detailError: err instanceof Error ? err.message : "Failed to load problem",
      });
    }
  },
}));
