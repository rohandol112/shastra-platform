import contestExamRepository from '../repositories/contestExamRepository';
import contestSectionRepository, { MCQ_KINDS, type SectionKind } from '../repositories/contestSectionRepository';
import db from '../config/db';
import { AssessmentAccessError, assessmentAccessService } from './assessment/assessmentAccessService';
import { isAttemptExpired } from './assessment/assessmentDomain';
import { getContestAssessmentDeadline } from './assessment/assessmentTiming';
import { contestQuestionAttemptRepository } from '../repositories/contestQuestionAttemptRepository';

type ServiceResult<T> = { success: true; data: T } | { success: false; error: string; code: string };

const fail = (error: string, code: string): ServiceResult<never> => ({ success: false, error, code });

export class ContestExamService {
  /**
   * Resolves a contest by id OR slug.
   *
   * id is cast to text deliberately: the client routes by slug
   * (/contests/placment-mock-1/sections), and comparing a uuid column against
   * "placment-mock-1" makes Postgres throw `invalid input syntax for type uuid`
   * before the slug branch is ever evaluated. That surfaced as every
   * section-by-slug call 500ing, which the arena read as "this contest has no
   * sections" and silently hid the Sections button.
   */
  private async loadContest(contestId: string) {
    const { rows } = await db.raw(`SELECT * FROM contests WHERE id::text = ? OR slug = ? LIMIT 1`, [
      contestId,
      contestId,
    ]);
    return rows[0] || null;
  }

  /**
   * The student's view of a contest: every section, whether it is started,
   * finished, or still open, and how long is left on each.
   *
   * Sections are independent — a student may sit them in any order, skip one
   * entirely, and come back to another while its clock runs.
   */
  async getPaper(contestId: string, userId: string): Promise<ServiceResult<any>> {
    let access;
    try {
      access = await assessmentAccessService.resolve({ userId, contestId, requireActive: false });
    } catch (err) {
      if (err instanceof AssessmentAccessError) return fail(err.message, err.code);
      throw err;
    }
    const contest = access.contest!;

    // Expiration is server-authoritative and lazy: a lightweight paper read
    // closes any abandoned section sittings before reporting progress. This
    // keeps standings correct even when a candidate never sends another
    // heartbeat after their timer expires.
    const { rows: expiredAttempts } = await db.raw(
      `SELECT contest_section_attempts.id FROM contest_section_attempts
       JOIN contests c ON c.id = contest_section_attempts."contestId"
       WHERE contest_section_attempts."contestId" = ?
         AND contest_section_attempts."userId" = ?
         AND contest_section_attempts.status = 'IN_PROGRESS'
         AND (("expiresAt" IS NOT NULL AND "expiresAt" <= NOW()) OR
              CASE
                WHEN c.duration IS NULL THEN c."endTime"
                ELSE LEAST(c."endTime", c."startTime" + (c.duration * interval '1 minute'))
              END <= NOW())`,
      [contest.id, userId],
    );
    for (const expired of expiredAttempts) await this.finishSection(expired.id, userId);

    const sections = await contestSectionRepository.listByContest(contest.id);
    const attempts = await contestExamRepository.listAttempts(contest.id, userId);
    const bySection = new Map<string, any>(attempts.map((a: any) => [a.sectionId, a]));

    return {
      success: true,
      data: {
        contest: {
          id: contest.id,
          title: contest.title,
          slug: contest.slug,
          status: contest.status,
          startTime: contest.startTime,
          endTime: contest.endTime,
          duration: contest.duration,
          assessmentMode: contest.assessmentMode || 'LEGACY',
        },
        sections: sections.map((s: any) => {
          const attempt = bySection.get(s.id);
          return {
            id: s.id,
            kind: s.kind,
            title: s.title,
            instructions: s.instructions,
            orderIndex: s.orderIndex,
            durationMinutes: s.durationMinutes,
            totalMarks: s.totalMarks,
            questionCount: s.questions.length,
            problemCount: s.problems.length,
            status: attempt?.status ?? 'NOT_STARTED',
            startedAt: attempt?.startedAt ?? null,
            expiresAt: attempt?.expiresAt ?? null,
            score: attempt && attempt.status !== 'IN_PROGRESS' ? Number(attempt.score) : null,
          };
        }),
      },
    };
  }

  /** True once the section clock (or the contest) has run out. */
  private isExpired(attempt: any, contest: any): boolean {
    return isAttemptExpired({
      expiresAt: attempt.expiresAt,
      contestEndTime: getContestAssessmentDeadline(contest) ?? contest.endTime,
    });
  }

  /**
   * Opens (or resumes) an MCQ section and returns its paper without the answer
   * key. Re-entering resumes the same sitting — the clock never restarts.
   */
  async openSection(contestId: string, kind: string, userId: string): Promise<ServiceResult<any>> {
    const contest = await this.loadContest(contestId);
    if (!contest) return fail('Contest not found', 'NOT_FOUND');
    const section = await contestSectionRepository.findByContestAndKind(contest.id, kind as SectionKind);
    if (!section) return fail('This contest has no such section', 'NOT_FOUND');

    try {
      await assessmentAccessService.resolve({
        userId,
        contestId: contest.id,
        sectionId: section.id,
        requireActive: true,
      });
    } catch (err) {
      if (err instanceof AssessmentAccessError) return fail(err.message, err.code);
      throw err;
    }

    if (contest.assessmentMode === 'SEQUENTIAL') {
      const { rows: prior } = await db.raw(
        `SELECT s.title, COALESCE(a.status, 'NOT_STARTED') AS status
         FROM contest_sections s
         LEFT JOIN contest_section_attempts a ON a."sectionId" = s.id AND a."userId" = ?
         WHERE s."contestId" = ? AND s."isEnabled" = true AND s."orderIndex" < ?
         ORDER BY s."orderIndex" ASC`,
        [userId, contest.id, section.orderIndex],
      );
      const blocked = prior.find((row: any) => !['COMPLETED', 'TIMED_OUT'].includes(String(row.status).toUpperCase()));
      if (blocked) return fail(`Complete the ${blocked.title} section before continuing`, 'SECTION_LOCKED');
    }

    const attempt = await contestExamRepository.openAttempt({
      contestId: contest.id,
      sectionId: section.id,
      userId,
      durationMinutes: section.durationMinutes ?? null,
      contestEndTime: getContestAssessmentDeadline(contest) ?? contest.endTime,
    });

    // A student who leaves and returns after the clock ran out gets the section
    // closed and scored rather than a live paper.
    if (attempt.status === 'IN_PROGRESS' && this.isExpired(attempt, contest)) {
      const closed = await contestExamRepository.finishAttempt(attempt.id, 'TIMED_OUT');
      await contestExamRepository.syncParticipationScore(contest.id, userId);
      return fail(`Time is up for the ${section.title} section (scored ${closed.score})`, 'SECTION_EXPIRED');
    }

    const isMcq = MCQ_KINDS.includes(section.kind as SectionKind);
    const questions = isMcq ? await contestExamRepository.getSectionPaper(section.id, attempt.id) : undefined;
    const problems = !isMcq ? await contestExamRepository.getSectionProblems(section.id, userId, contest.id) : undefined;

    return {
      success: true,
      data: {
        attemptId: attempt.id,
        section: {
          id: section.id,
          kind: section.kind,
          title: section.title,
          instructions: section.instructions,
          durationMinutes: section.durationMinutes,
          totalMarks: section.totalMarks,
          aiTokenBudget: (section as any).aiTokenBudget ?? null,
        },
        status: attempt.status,
        startedAt: attempt.startedAt,
        expiresAt: attempt.expiresAt,
        questions,
        problems,
      },
    };
  }

  private async loadLiveAttempt(attemptId: string, userId: string) {
    try {
      const access = await assessmentAccessService.resolve({ userId, attemptId, requireActive: false });
      return { attempt: access.attempt, contest: access.contest, section: access.section };
    } catch (err) {
      if (err instanceof AssessmentAccessError) return { error: fail(err.message, err.code) };
      throw err;
    }
  }

  /**
   * Starts or resumes the immutable timer for one item in the candidate's
   * paper. The membership check is server-side so a client cannot start a
   * timer for an item that was not assigned to its section/paper.
   */
  private async startOrValidateItem(
    attempt: any,
    contest: any,
    userId: string,
    itemType: 'MCQ' | 'PROBLEM',
    itemId: string,
  ) {
    const isMcq = MCQ_KINDS.includes(attempt.kind as SectionKind);
    if ((itemType === 'MCQ') !== isMcq) {
      return { error: fail('This item does not belong to the active section', 'INVALID_INPUT') };
    }

    const config = await contestExamRepository.getItemTimerConfig(attempt.sectionId, itemType, itemId);
    if (!config) return { error: fail('That item is not part of this section', 'INVALID_INPUT') };

    if (itemType === 'MCQ') {
      const served = attempt.servedQuestionIds;
      if (Array.isArray(served) && served.length > 0 && !served.includes(itemId)) {
        return { error: fail('That question is not part of your paper', 'INVALID_INPUT') };
      }
    }

    const timer = await contestQuestionAttemptRepository.startOrGet({
      attemptId: attempt.id,
      userId,
      itemType,
      itemId,
      timeLimitMinutes: config.questionTimeLimitMinutes == null ? null : Number(config.questionTimeLimitMinutes),
      sectionExpiresAt: attempt.expiresAt,
      contestDeadline: getContestAssessmentDeadline(contest),
    });
    if (contestQuestionAttemptRepository.isExpired(timer)) {
      return { error: fail('Time is up for this question', 'QUESTION_EXPIRED') };
    }
    return { timer };
  }

  /** Creates/resumes the question timer used by the assessment UI. */
  async startQuestion(
    attemptId: string,
    userId: string,
    itemType: string,
    itemId: string,
  ): Promise<ServiceResult<any>> {
    const loaded = await this.loadLiveAttempt(attemptId, userId);
    if (loaded.error) return loaded.error;
    const { attempt, contest } = loaded;
    const type = String(itemType).toUpperCase();
    if (!['MCQ', 'PROBLEM'].includes(type) || !itemId) {
      return fail('A valid item type and item id are required', 'INVALID_INPUT');
    }
    if (attempt.status !== 'IN_PROGRESS') return fail('This section is already submitted', 'SECTION_CLOSED');
    if (this.isExpired(attempt, contest)) {
      await contestExamRepository.finishAttempt(attempt.id, 'TIMED_OUT');
      await contestExamRepository.syncParticipationScore(attempt.contestId, userId);
      return fail('Time is up for this section', 'SECTION_EXPIRED');
    }

    const result = await this.startOrValidateItem(attempt, contest, userId, type as 'MCQ' | 'PROBLEM', itemId);
    if (result.error) return result.error;
    return {
      success: true,
      data: {
        itemType: type,
        itemId,
        timeLimitMinutes: result.timer.timeLimitMinutes == null ? null : Number(result.timer.timeLimitMinutes),
        startedAt: result.timer.startedAt,
        expiresAt: result.timer.expiresAt,
      },
    };
  }

  /** Saves one answer. Passing a null option clears it without penalty. */
  async answer(
    attemptId: string,
    userId: string,
    input: { questionId: string; selectedOptionId: string | null; timeSpentSeconds?: number }
  ): Promise<ServiceResult<any>> {
    const loaded = await this.loadLiveAttempt(attemptId, userId);
    if (loaded.error) return loaded.error;
    const { attempt, contest } = loaded;

    if (attempt.status !== 'IN_PROGRESS') return fail('This section is already submitted', 'SECTION_CLOSED');

    if (this.isExpired(attempt, contest)) {
      await contestExamRepository.finishAttempt(attempt.id, 'TIMED_OUT');
      await contestExamRepository.syncParticipationScore(attempt.contestId, userId);
      return fail('Time is up for this section', 'SECTION_EXPIRED');
    }

    if (!input.questionId) return fail('questionId is required', 'INVALID_INPUT');

    try {
      const timer = await this.startOrValidateItem(attempt, contest, userId, 'MCQ', input.questionId);
      if (timer.error) return timer.error;
      const response = await contestExamRepository.saveResponse({
        attemptId: attempt.id,
        sectionId: attempt.sectionId,
        questionId: input.questionId,
        selectedOptionId: input.selectedOptionId ?? null,
        timeSpentSeconds: input.timeSpentSeconds,
      });
      // isCorrect/marksAwarded are stored but deliberately not returned — echoing
      // them back would let a student probe the answer key one submit at a time.
      return {
        success: true,
        data: { questionId: response.questionId, selectedOptionId: response.selectedOptionId, saved: true },
      };
    } catch (err: any) {
      return fail(err.message || 'Failed to save answer', 'INVALID_INPUT');
    }
  }

  /** Submits the section, scores it, and folds the result into the standing. */
  async finishSection(attemptId: string, userId: string): Promise<ServiceResult<any>> {
    const loaded = await this.loadLiveAttempt(attemptId, userId);
    if (loaded.error) return loaded.error;
    const { attempt, contest } = loaded;

    const status = this.isExpired(attempt, contest) ? 'TIMED_OUT' : 'COMPLETED';
    let finished: any;

    const isProblemSection = ['CODING', 'AI_ASSISTED_CODE', 'PROMPT_ENGINEERING'].includes(attempt.kind);
    if (isProblemSection) {
      let totalScore = 0;
      if (attempt.kind === 'PROMPT_ENGINEERING') {
        const { rows } = await db.raw(
          `SELECT COALESCE(SUM(best_score), 0) as total FROM (
             SELECT MAX((ps.score / 100.0) * (COALESCE(cp.points, 100) + COALESCE(cp."bonusPoints", 0))) as best_score
             FROM prompt_submissions ps
             JOIN "contestProblems" cp
               ON cp."contestId" = ps."contestId"
              AND cp."sectionId" = ps."sectionId"
              AND cp."problemId" = ps."problemId"
             WHERE ps."contestId" = ? AND ps."sectionId" = ? AND ps."userId" = ?
               AND ps.status IN ('ACCEPTED', 'PARTIAL', 'WRONG_ANSWER')
               AND ps."attemptId" = ?
             GROUP BY ps."problemId"
           ) s`,
          [attempt.contestId, attempt.sectionId, userId, attempt.id]
        );
        totalScore = Number(rows[0]?.total || 0);
      } else {
        const { rows } = await db.raw(
          `SELECT COALESCE(SUM(best_score), 0) as total FROM (
             SELECT MAX((COALESCE(s.score, 0) / 100.0) * (COALESCE(cp.points, 100) + COALESCE(cp."bonusPoints", 0))) as best_score
             FROM submissions s
             JOIN "contestProblems" cp
               ON cp."contestId" = s."contestId"
              AND cp."problemId" = s."problemId"
              AND cp."sectionId" = ?
             WHERE s."contestId" = ? AND s."userId" = ?
             GROUP BY s."problemId"
           ) sub`,
          [attempt.sectionId, attempt.contestId, userId]
        );
        totalScore = Number(rows[0]?.total || 0);
      }

      const { rows: updated } = await db.raw(
        `UPDATE contest_section_attempts
         SET status = ?, score = ?, "completedAt" = COALESCE("completedAt", NOW()), "updatedAt" = NOW()
         WHERE id = ? AND "userId" = ? RETURNING *`,
        [status, totalScore, attempt.id, userId]
      );
      finished = updated[0] || attempt;
    } else {
      finished = await contestExamRepository.finishAttempt(attempt.id, status);
    }

    const standing = await contestExamRepository.syncParticipationScore(attempt.contestId, userId);

    return {
      success: true,
      data: {
        attemptId: finished.id,
        status: finished.status,
        score: Number(finished.score || 0),
        totalQuestions: finished.totalQuestions,
        correctAnswers: finished.correctAnswers,
        wrongAnswers: finished.wrongAnswers,
        unanswered: finished.unanswered,
        standing,
      },
    };
  }
}

export const contestExamService = new ContestExamService();
