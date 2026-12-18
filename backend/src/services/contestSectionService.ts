import contestSectionRepository, {
  SECTION_KINDS,
  MCQ_KINDS,
  type SectionKind,
} from '../repositories/contestSectionRepository';
import { aptitudeRepository } from '../repositories/aptitudeRepository';
import { parseBulkQuestions } from './bulkQuestionParser';
import db from '../config/db';
import crypto from 'crypto';
import {
  MAX_QUESTION_TIME_LIMIT_MINUTES,
  MIN_QUESTION_TIME_LIMIT_MINUTES,
} from './assessment/assessmentTiming';

type ServiceResult<T> = { success: true; data: T } | { success: false; error: string; code: string };

function isKind(value: unknown): value is SectionKind {
  return (SECTION_KINDS as readonly string[]).includes(String(value));
}

/** APTITUDE and TECHNICAL hold MCQs; CODING holds problems. */
function expectsQuestions(kind: SectionKind): boolean {
  return MCQ_KINDS.includes(kind);
}

function normaliseQuestionTime(value: unknown): number | null {
  if (value == null || value === '') return null;
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes >= MIN_QUESTION_TIME_LIMIT_MINUTES && minutes <= MAX_QUESTION_TIME_LIMIT_MINUTES
    ? minutes
    : NaN;
}

/**
 * Draws `count` items uniformly at random, without replacement.
 *
 * Uses crypto.randomInt rather than Math.random: this decides which questions
 * appear on a graded paper, so the draw should not be predictable from a seed,
 * and randomInt is free of the modulo bias a `Math.random() * n | 0` shuffle
 * can carry. Fisher-Yates over a copy, so the caller's array is untouched.
 */
function sampleRandom<T>(items: T[], count: number): T[] {
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

const DEFAULT_CATEGORY: Record<SectionKind, string> = {
  CODING: 'QUANTITATIVE',
  APTITUDE: 'QUANTITATIVE',
  TECHNICAL: 'TECHNICAL',
  AI_ASSISTED_CODE: 'TECHNICAL',
  PROMPT_ENGINEERING: 'TECHNICAL',
};

export class ContestSectionService {
  async listSections(contestId: string, opts: { includeAnswers?: boolean } = {}): Promise<ServiceResult<any>> {
    try {
      const sections = await contestSectionRepository.listByContest(contestId, opts);
      return { success: true, data: sections };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to load sections', code: 'SERVER_ERROR' };
    }
  }

  /**
   * Declares which of the three sections a contest runs. Sections are optional
   * and independent — an admin can ship coding-only, aptitude-only, or all three.
   * Omitting a kind (or sending enabled:false) removes it along with its content.
   */
  async configureSections(contestId: string, sections: unknown, assessmentMode?: unknown): Promise<ServiceResult<any>> {
    if (!Array.isArray(sections) || sections.length === 0) {
      return { success: false, error: 'Provide at least one section', code: 'INVALID_INPUT' };
    }

    const seen = new Set<string>();
    for (const s of sections as any[]) {
      if (!isKind(s?.kind)) {
        return {
          success: false,
          error: `Unknown section kind "${s?.kind}". Expected one of ${SECTION_KINDS.join(', ')}`,
          code: 'INVALID_INPUT',
        };
      }
      if (seen.has(s.kind)) {
        return { success: false, error: `Duplicate section "${s.kind}"`, code: 'INVALID_INPUT' };
      }
      seen.add(s.kind);

      if (s.durationMinutes != null && (!Number.isFinite(Number(s.durationMinutes)) || Number(s.durationMinutes) <= 0)) {
        return { success: false, error: `Section "${s.kind}" duration must be a positive number`, code: 'INVALID_INPUT' };
      }
    }

    const { rows: contests } = await db.raw(`SELECT id FROM contests WHERE id = ?`, [contestId]);
    if (contests.length === 0) {
      return { success: false, error: 'Contest not found', code: 'NOT_FOUND' };
    }

    try {
      const mode = assessmentMode == null ? null : String(assessmentMode).toUpperCase();
      if (mode != null && !['LEGACY', 'FLEXIBLE', 'SEQUENTIAL'].includes(mode)) {
        return { success: false, error: 'assessmentMode must be LEGACY, FLEXIBLE, or SEQUENTIAL', code: 'INVALID_INPUT' };
      }
      const enabled = (sections as any[]).filter((s) => s.enabled !== false && s.isEnabled !== false);
      if (enabled.length === 0) {
        return { success: false, error: 'At least one section must stay enabled', code: 'INVALID_INPUT' };
      }

      const saved = [];
      for (let i = 0; i < enabled.length; i++) {
        const s = enabled[i];
        saved.push(
          await contestSectionRepository.upsertSection(contestId, {
            kind: s.kind,
            title: s.title,
            instructions: s.instructions ?? null,
            orderIndex: s.orderIndex ?? i,
            durationMinutes: s.durationMinutes != null ? Number(s.durationMinutes) : null,
            isEnabled: true,
            questionsToServe: s.questionsToServe != null ? Number(s.questionsToServe) : null,
            shuffleQuestions: s.shuffleQuestions !== false,
            aiTokenBudget: s.aiTokenBudget != null ? Number(s.aiTokenBudget) : null,
          })
        );
      }

      // Drop any section the admin turned off in this save.
      const keep = enabled.map((s) => s.kind);
      await db.raw(`DELETE FROM contest_sections WHERE "contestId" = ? AND NOT (kind = ANY(?))`, [contestId, keep]);
      if (mode != null) await db.raw(`UPDATE contests SET "assessmentMode" = ?, "updatedAt" = NOW() WHERE id = ?`, [mode, contestId]);

      return { success: true, data: saved };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to configure sections', code: 'SERVER_ERROR' };
    }
  }

  private async resolveSection(contestId: string, kind: string) {
    if (!isKind(kind)) return null;
    return await contestSectionRepository.findByContestAndKind(contestId, kind);
  }

  /** Attaches existing coding problems to the CODING section. */
  async setProblems(contestId: string, kind: string, items: unknown): Promise<ServiceResult<any>> {
    const section = await this.resolveSection(contestId, kind);
    if (!section) return { success: false, error: 'Section not found on this contest', code: 'NOT_FOUND' };
    if (expectsQuestions(section.kind)) {
      return { success: false, error: `Section "${section.kind}" holds MCQs, not coding problems`, code: 'INVALID_INPUT' };
    }
    if (!Array.isArray(items)) {
      return { success: false, error: 'Expected an array of problems', code: 'INVALID_INPUT' };
    }

    const normalised = (items as any[]).map((it) =>
      typeof it === 'string'
        ? { problemId: it, questionTimeLimitMinutes: null }
        : {
            problemId: it?.problemId,
            points: it?.points,
            bonusPoints: it?.bonusPoints,
            questionTimeLimitMinutes: normaliseQuestionTime(it?.questionTimeLimitMinutes),
          }
    );
    if (normalised.some((it) => !it.problemId)) {
      return { success: false, error: 'Every entry needs a problemId', code: 'INVALID_INPUT' };
    }
    if (normalised.some((it) => Number.isNaN(it.questionTimeLimitMinutes))) {
      return {
        success: false,
        error: `Question time must be a whole number between ${MIN_QUESTION_TIME_LIMIT_MINUTES} and ${MAX_QUESTION_TIME_LIMIT_MINUTES} minutes`,
        code: 'INVALID_INPUT',
      };
    }

    try {
      const attached = await contestSectionRepository.setSectionProblems(contestId, section.id, normalised);
      const totalMarks = await contestSectionRepository.recalculateTotalMarks(section.id);
      return { success: true, data: { sectionId: section.id, count: attached.length, totalMarks } };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to attach problems', code: 'SERVER_ERROR' };
    }
  }

  /** Attaches existing bank MCQs to an APTITUDE or TECHNICAL section. */
  async setQuestions(contestId: string, kind: string, items: unknown): Promise<ServiceResult<any>> {
    const section = await this.resolveSection(contestId, kind);
    if (!section) return { success: false, error: 'Section not found on this contest', code: 'NOT_FOUND' };
    if (!expectsQuestions(section.kind)) {
      return { success: false, error: 'The coding section holds problems, not MCQs', code: 'INVALID_INPUT' };
    }
    if (!Array.isArray(items)) {
      return { success: false, error: 'Expected an array of questions', code: 'INVALID_INPUT' };
    }

    const normalised = (items as any[]).map((it) =>
      typeof it === 'string'
        ? { questionId: it, questionTimeLimitMinutes: null }
        : {
            questionId: it?.questionId,
            marks: it?.marks,
            negativeMarks: it?.negativeMarks,
            questionTimeLimitMinutes: normaliseQuestionTime(it?.questionTimeLimitMinutes),
          }
    );
    if (normalised.some((it) => !it.questionId)) {
      return { success: false, error: 'Every entry needs a questionId', code: 'INVALID_INPUT' };
    }
    if (normalised.some((it) => Number.isNaN(it.questionTimeLimitMinutes))) {
      return {
        success: false,
        error: `Question time must be a whole number between ${MIN_QUESTION_TIME_LIMIT_MINUTES} and ${MAX_QUESTION_TIME_LIMIT_MINUTES} minutes`,
        code: 'INVALID_INPUT',
      };
    }

    try {
      const linked = await contestSectionRepository.setSectionQuestions(section.id, normalised);
      const totalMarks = await contestSectionRepository.recalculateTotalMarks(section.id);
      return { success: true, data: { sectionId: section.id, count: linked.length, totalMarks } };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to attach questions', code: 'SERVER_ERROR' };
    }
  }

  /**
   * Writes new MCQs straight into the bank and attaches them to the section in
   * one call — this backs both "write a question" and "bulk upload" in the admin
   * UI, which differ only in how many rows arrive.
   *
   * `append` keeps whatever the section already had; the default replaces it.
   */
  async bulkImportQuestions(
    contestId: string,
    kind: string,
    payload: unknown,
    opts: { format?: 'json' | 'csv' | 'text'; createdBy?: string; append?: boolean; limit?: number } = {}
  ): Promise<ServiceResult<any>> {
    const section = await this.resolveSection(contestId, kind);
    if (!section) return { success: false, error: 'Section not found on this contest', code: 'NOT_FOUND' };
    if (!expectsQuestions(section.kind)) {
      return { success: false, error: 'The coding section holds problems, not MCQs', code: 'INVALID_INPUT' };
    }

    const { questions: parsed, errors } = parseBulkQuestions(payload, {
      defaultCategory: DEFAULT_CATEGORY[section.kind as SectionKind],
      format: opts.format,
    });

    if (parsed.length === 0) {
      return {
        success: false,
        error: errors[0]?.message ? `No valid questions found. First problem: ${errors[0].message}` : 'No valid questions found',
        code: 'INVALID_INPUT',
      };
    }

    // Draw a random subset when a limit is given, so one bank file can supply
    // many contests without every paper being identical. Only the drawn
    // questions are written to the bank — an unused question is not imported.
    if (opts.limit != null && (!Number.isInteger(opts.limit) || opts.limit < 1)) {
      return { success: false, error: 'limit must be a positive whole number', code: 'INVALID_INPUT' };
    }
    const limit = opts.limit ?? parsed.length;
    if (opts.limit != null && opts.limit > parsed.length) {
      return {
        success: false,
        error: `Asked for ${opts.limit} questions but the upload only has ${parsed.length} valid one(s)`,
        code: 'INVALID_INPUT',
      };
    }
    const questions = limit >= parsed.length ? parsed : sampleRandom(parsed, limit);

    try {
      const created = [];
      for (const q of questions) {
        created.push(await aptitudeRepository.createQuestion({ ...q, createdBy: opts.createdBy }));
      }

      const existing = opts.append
        ? (await contestSectionRepository.listByContest(contestId))
            .find((s: any) => s.id === section.id)
            ?.questions.map((q: any) => ({ questionId: q.questionId, marks: q.marks, negativeMarks: q.negativeMarks })) || []
        : [];

      const items = [
        ...existing,
        ...created.map((q: any, i: number) => ({
          questionId: q.id,
          marks: questions[i].marks ?? 10,
          negativeMarks: questions[i].negativeMarks ?? 0,
        })),
      ];

      await contestSectionRepository.setSectionQuestions(section.id, items);
      const totalMarks = await contestSectionRepository.recalculateTotalMarks(section.id);

      return {
        success: true,
        data: {
          sectionId: section.id,
          imported: created.length,
          attached: items.length,
          totalMarks,
          // How big the pool was, so the admin can see 10 of 48 were drawn.
          availableInUpload: parsed.length,
          randomlySelected: questions.length < parsed.length,
          // Surfaced so the admin sees exactly which rows were dropped.
          skipped: errors,
        },
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to import questions', code: 'SERVER_ERROR' };
    }
  }

  /** Dry run: validates an upload and reports errors without writing anything. */
  async previewBulkImport(kind: string, payload: unknown, format?: 'json' | 'csv' | 'text'): Promise<ServiceResult<any>> {
    if (!isKind(kind)) {
      return { success: false, error: `Unknown section kind "${kind}"`, code: 'INVALID_INPUT' };
    }
    const { questions, errors } = parseBulkQuestions(payload, {
      defaultCategory: DEFAULT_CATEGORY[kind],
      format,
    });
    return {
      success: true,
      data: { valid: questions.length, errors, sample: questions.slice(0, 5) },
    };
  }
}

export const contestSectionService = new ContestSectionService();
