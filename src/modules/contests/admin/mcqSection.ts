import type { McqSectionState } from "@/modules/contests/admin/McqSectionEditor";

export const emptyMcqSection = (): McqSectionState => ({ picked: [], written: [], uploads: [] });

export function countMcqQuestions(state: McqSectionState): number {
  return (
    state.picked.length +
    state.written.length +
    state.uploads.reduce((sum, u) => sum + Math.min(u.limit ?? u.validCount, u.validCount), 0)
  );
}
