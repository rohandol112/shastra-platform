function normalizeForCopyCheck(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/```[a-z0-9_+-]*/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Detects a prompt that is only the assessment statement copied back into the
 * answer box. This is a small integrity check, not a semantic quality score:
 * candidates are still free to restate requirements in an original prompt.
 */
export function isCopiedProblemStatement(promptText: string, problemStatement: string): boolean {
  const prompt = normalizeForCopyCheck(promptText);
  const statement = normalizeForCopyCheck(problemStatement);
  if (!prompt || !statement || statement.length < 80) return false;
  if (prompt === statement) return true;

  // Rendered Markdown copy/paste can lose fences and punctuation. If the full
  // normalized statement is present, it is still a pasted statement even when
  // the candidate wrapped it in a title, examples, or other page chrome.
  if (prompt.includes(statement)) return true;

  const statementWords = statement.split(' ');
  const promptWords = new Set(prompt.split(' '));
  const matchedWords = statementWords.filter((word) => promptWords.has(word)).length;
  return statementWords.length >= 20
    && prompt.length <= Math.ceil(statement.length * 1.5)
    && matchedWords / statementWords.length >= 0.96;
}
