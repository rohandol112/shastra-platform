import type { CreateQuestionDTO } from '../repositories/aptitudeRepository';

export const QUESTION_CATEGORIES = [
  'QUANTITATIVE',
  'LOGICAL',
  'VERBAL',
  'BRAIN_TEASER',
  'TECHNICAL',
] as const;

export const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];

export type ParsedQuestion = CreateQuestionDTO & { marks?: number; negativeMarks?: number };

export type ParseOutcome = {
  questions: ParsedQuestion[];
  errors: Array<{ row: number; message: string }>;
};

/**
 * Splits one CSV line, honouring "quoted, fields" and "" escapes. Question text
 * routinely contains commas, so a naive split(',') mangles real uploads.
 */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(field);
      field = '';
    } else {
      field += ch;
    }
  }
  out.push(field);
  return out.map((f) => f.trim());
}

/**
 * An option line: "A) text", "(A) text", "A. text", "A: text", "A - text".
 * The marker after the letter is required, so an ordinary sentence starting
 * with a capital letter is not mistaken for an option.
 */
const OPTION_LINE = /^\s*\(?([A-Fa-f])\)?\s*[).:\-]\s*(.+)$/;

/** "ANSWER: B", "Ans - D", "Correct Answer: C". */
const ANSWER_LINE = /^\s*(?:ANSWER|ANS|CORRECT(?:\s+ANSWER)?)\s*[:\-]?\s*(.+?)\s*$/i;

/**
 * "TOPIC: SQL" / "SUBJECT: OS" — the sub-section this question belongs to.
 * A topic line applies to the question it appears in, and then carries forward
 * to the following questions until another topic line changes it, so a bank
 * file can be written as "TOPIC: SQL" once followed by twenty SQL questions.
 */
const TOPIC_LINE = /^\s*(?:TOPIC|SUBJECT|TAG)\s*[:\-]\s*(.+?)\s*$/i;

/** True for the plain-text question-bank format (options + an ANSWER line). */
function looksLikeAnswerBlocks(text: string): boolean {
  return /^\s*(?:ANSWER|ANS|CORRECT(?:\s+ANSWER)?)\s*[:\-]/im.test(text);
}

/**
 * Parses the plain-text bank format: a question (possibly spanning several
 * lines), lettered options, then an ANSWER line, with blocks separated by blank
 * lines. This is what question banks are actually written in, so it is accepted
 * alongside CSV and JSON rather than making staff convert first.
 */
function parseAnswerBlocks(text: string, defaultCategory: string): ParseOutcome {
  const errors: ParseOutcome['errors'] = [];
  const questions: ParsedQuestion[] = [];

  // Driven by the ANSWER line rather than by blank lines. Aiken exports often
  // run questions back to back with no separator, so splitting on blank lines
  // would collapse the whole file into a single malformed block.
  const lines = text.split(/\r?\n/).map((l) => l.trim());

  let questionLines: string[] = [];
  let optionTexts: string[] = [];
  let seenOption = false;
  let row = 0;
  // Sticky: set once, applies to every question after it until changed.
  let currentTopic = '';

  const flush = (answerRaw: string) => {
    row++;
    if (optionTexts.length === 0) {
      errors.push({ row, message: 'No lettered options found for this question' });
    } else {
      // "D) All of the above" and "D" both mean option D.
      let answer = answerRaw.trim();
      const keyOnly = answer.match(/^\(?([A-Fa-f])\)?[.:]?$/);
      if (keyOnly) answer = keyOnly[1];
      else {
        const keyPrefixed = answer.match(/^\(?([A-Fa-f])\)?\s*[).:\-]\s+/);
        // Last resort, for extracted PDFs where the following sentence ran on
        // into the answer line: a lone leading letter is the key.
        const keyThenText = answer.match(/^\(?([A-Fa-f])\)?\s+\S/);
        if (keyPrefixed) answer = keyPrefixed[1];
        else if (keyThenText) answer = keyThenText[1];
      }

      const q = buildQuestion(
        row,
        {
          questionText: questionLines.join(' '),
          category: undefined,
          difficulty: undefined,
          topic: currentTopic || undefined,
          optionTexts,
          correct: answer,
        },
        defaultCategory,
        errors
      );
      if (q) questions.push(q);
    }

    questionLines = [];
    optionTexts = [];
    seenOption = false;
  };

  for (const line of lines) {
    if (!line) continue;

    // Checked before options so "TOPIC: ..." is never read as question text.
    const topicMatch = line.match(TOPIC_LINE);
    if (topicMatch) {
      currentTopic = topicMatch[1].trim();
      continue;
    }

    // Tested before options so "ANSWER: B" is never read as an option line.
    const answerMatch = line.match(ANSWER_LINE);
    if (answerMatch) {
      flush(answerMatch[1]);
      continue;
    }

    const optionMatch = line.match(OPTION_LINE);
    if (optionMatch) {
      seenOption = true;
      optionTexts.push(optionMatch[2].trim());
      continue;
    }

    // Before the first option: question stem (may span lines). After: a wrapped
    // continuation of the option above.
    if (!seenOption) questionLines.push(line);
    else if (optionTexts.length > 0) optionTexts[optionTexts.length - 1] += ` ${line}`;
  }

  // A trailing question with options but no ANSWER line is reported, not dropped.
  if (questionLines.length > 0 || optionTexts.length > 0) {
    errors.push({ row: row + 1, message: 'Last question has no ANSWER line' });
  }

  return { questions, errors };
}

function normaliseEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const v = String(value ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  return (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

/**
 * Accepts the answer as a key ("B"), a 1-based index ("2"), or the literal
 * option text — uploads from a spreadsheet use all three in practice.
 */
function resolveCorrectIndex(correct: unknown, optionTexts: string[]): number {
  const raw = String(correct ?? '').trim();
  if (!raw) return -1;

  const asKey = raw.toUpperCase();
  const keyIndex = OPTION_KEYS.indexOf(asKey);
  if (keyIndex >= 0 && keyIndex < optionTexts.length) return keyIndex;

  const asNumber = Number(raw);
  if (Number.isInteger(asNumber) && asNumber >= 1 && asNumber <= optionTexts.length) return asNumber - 1;

  const textIndex = optionTexts.findIndex((t) => t.toLowerCase() === raw.toLowerCase());
  return textIndex;
}

function buildQuestion(
  row: number,
  input: {
    title?: unknown;
    questionText?: unknown;
    category?: unknown;
    difficulty?: unknown;
    explanation?: unknown;
    marks?: unknown;
    negativeMarks?: unknown;
    optionTexts: string[];
    correct: unknown;
    /** Free-text sub-section: SQL, DSA, OS, Quant... the admin's own split. */
    topic?: unknown;
    /** Diagram attached to the question itself (uploaded via /api/media). */
    imageMediaId?: unknown;
    /** Diagram per option, positionally aligned with optionTexts. */
    optionImages?: (string | null | undefined)[];
  },
  defaultCategory: string,
  errors: ParseOutcome['errors']
): ParsedQuestion | null {
  const questionText = String(input.questionText ?? '').trim();
  const questionImage = input.imageMediaId ? String(input.imageMediaId) : null;

  // A question carrying only a diagram is legitimate ("identify the circuit"),
  // so empty text is only fatal when there is no image either.
  if (!questionText && !questionImage) {
    errors.push({ row, message: 'Question text is empty' });
    return null;
  }

  // Keep index alignment with optionImages: filter AFTER pairing, not before.
  const paired = input.optionTexts
    .map((o, i) => ({
      text: String(o ?? '').trim(),
      imageMediaId: input.optionImages?.[i] ? String(input.optionImages[i]) : null,
    }))
    .filter((o) => o.text || o.imageMediaId);
  const optionTexts = paired.map((o) => o.text);

  if (paired.length < 2) {
    errors.push({ row, message: `Needs at least 2 options, found ${paired.length}` });
    return null;
  }

  const correctIndex = resolveCorrectIndex(input.correct, optionTexts);
  if (correctIndex < 0) {
    errors.push({ row, message: `Correct answer "${String(input.correct ?? '')}" does not match any option` });
    return null;
  }

  const title = String(input.title ?? '').trim() || questionText.slice(0, 80) || 'Untitled question';

  return {
    title,
    questionText,
    category: normaliseEnum(input.category, QUESTION_CATEGORIES, defaultCategory as any),
    difficulty: normaliseEnum(input.difficulty, DIFFICULTIES, 'MEDIUM'),
    explanation: String(input.explanation ?? '').trim() || undefined,
    topic: String(input.topic ?? '').trim() || undefined,
    imageMediaId: questionImage,
    points: Number(input.marks) > 0 ? Number(input.marks) : 10,
    negativePoints: Number(input.negativeMarks) > 0 ? Number(input.negativeMarks) : 0,
    marks: Number(input.marks) > 0 ? Number(input.marks) : 10,
    negativeMarks: Number(input.negativeMarks) > 0 ? Number(input.negativeMarks) : 0,
    options: paired.map((opt, i) => ({
      optionKey: OPTION_KEYS[i],
      optionText: opt.text,
      isCorrect: i === correctIndex,
      orderIndex: i + 1,
      imageMediaId: opt.imageMediaId,
    })),
  };
}

/**
 * Parses a bulk upload into questions plus per-row errors.
 *
 * Bad rows are collected rather than thrown so a 200-question paste with three
 * typos reports those three instead of failing the whole import.
 */
export function parseBulkQuestions(
  payload: unknown,
  { defaultCategory = 'QUANTITATIVE', format }: { defaultCategory?: string; format?: 'json' | 'csv' | 'text' } = {}
): ParseOutcome {
  const errors: ParseOutcome['errors'] = [];
  const questions: ParsedQuestion[] = [];

  // ---- Plain text / CSV ----
  if (format === 'csv' || format === 'text' || typeof payload === 'string') {
    const text = String(payload ?? '').trim();
    if (!text) return { questions, errors: [{ row: 0, message: 'Upload is empty' }] };

    // Detected rather than declared, so callers that only ever send "csv" still
    // handle a pasted question bank correctly.
    if (format === 'text' || looksLikeAnswerBlocks(text)) {
      return parseAnswerBlocks(text, defaultCategory);
    }

    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[\s_]+/g, ''));
    const col = (...names: string[]) => {
      for (const n of names) {
        const i = header.indexOf(n);
        if (i >= 0) return i;
      }
      return -1;
    };

    const qIdx = col('question', 'questiontext', 'q');
    if (qIdx < 0) {
      return {
        questions,
        errors: [{ row: 1, message: 'CSV header must contain a "question" column' }],
      };
    }

    const optionIdxs = ['optiona', 'optionb', 'optionc', 'optiond', 'optione', 'optionf']
      .map((n, i) => col(n, `option${i + 1}`, OPTION_KEYS[i].toLowerCase()))
      .filter((i) => i >= 0);
    const correctIdx = col('correct', 'correctanswer', 'answer');
    const titleIdx = col('title');
    const catIdx = col('category', 'type');
    const diffIdx = col('difficulty');
    const marksIdx = col('marks', 'points');
    const negIdx = col('negativemarks', 'negative', 'negativepoints');
    const explIdx = col('explanation', 'solution');
    const topicIdx = col('topic', 'subject', 'tag', 'subtopic');

    for (let i = 1; i < lines.length; i++) {
      const cells = splitCsvLine(lines[i]);
      const at = (idx: number) => (idx >= 0 ? cells[idx] : undefined);
      const q = buildQuestion(
        i + 1,
        {
          title: at(titleIdx),
          questionText: at(qIdx),
          category: at(catIdx),
          difficulty: at(diffIdx),
          explanation: at(explIdx),
          topic: at(topicIdx),
          marks: at(marksIdx),
          negativeMarks: at(negIdx),
          optionTexts: optionIdxs.map((idx) => cells[idx] ?? ''),
          correct: at(correctIdx),
        },
        defaultCategory,
        errors
      );
      if (q) questions.push(q);
    }

    return { questions, errors };
  }

  // ---- JSON ----
  const list = Array.isArray(payload) ? payload : (payload as any)?.questions;
  if (!Array.isArray(list)) {
    return { questions, errors: [{ row: 0, message: 'Expected a JSON array of questions, or CSV text' }] };
  }

  list.forEach((raw: any, i: number) => {
    const row = i + 1;
    if (!raw || typeof raw !== 'object') {
      errors.push({ row, message: 'Entry is not an object' });
      return;
    }

    // Rich shape: options are objects carrying their own isCorrect flag.
    if (Array.isArray(raw.options) && raw.options.some((o: any) => o && typeof o === 'object')) {
      const optionTexts = raw.options.map((o: any) => String(o?.optionText ?? o?.text ?? '').trim());
      const flagged = raw.options.findIndex((o: any) => o?.isCorrect === true);
      const correct = flagged >= 0 ? OPTION_KEYS[flagged] : raw.correctAnswer ?? raw.correct;
      const q = buildQuestion(
        row,
        {
          title: raw.title,
          questionText: raw.questionText ?? raw.question,
          category: raw.category,
          difficulty: raw.difficulty,
          explanation: raw.explanation,
          topic: raw.topic ?? raw.subject ?? raw.tag,
          marks: raw.marks ?? raw.points,
          negativeMarks: raw.negativeMarks ?? raw.negativePoints,
          optionTexts,
          correct,
          // Diagrams uploaded through /api/media. Only this shape carries them —
          // CSV and the plain-text bank format have nowhere to put an image.
          imageMediaId: raw.imageMediaId,
          optionImages: raw.options.map((o: any) => o?.imageMediaId ?? null),
        },
        defaultCategory,
        errors
      );
      if (q) questions.push(q);
      return;
    }

    // Flat shape: options are plain strings, answer given separately.
    const optionTexts = Array.isArray(raw.options)
      ? raw.options.map((o: any) => String(o ?? '').trim())
      : OPTION_KEYS.map((k) => raw[`option${k}`]).filter((v) => v !== undefined).map((v) => String(v).trim());

    const q = buildQuestion(
      row,
      {
        title: raw.title,
        questionText: raw.questionText ?? raw.question,
        category: raw.category,
        difficulty: raw.difficulty,
        explanation: raw.explanation,
        marks: raw.marks ?? raw.points,
        negativeMarks: raw.negativeMarks ?? raw.negativePoints,
        optionTexts,
        correct: raw.correctAnswer ?? raw.correct ?? raw.answer,
      },
      defaultCategory,
      errors
    );
    if (q) questions.push(q);
  });

  return { questions, errors };
}
