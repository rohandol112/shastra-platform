import { aptitudeRepository, CreateQuestionDTO, CreateTestDTO } from '../repositories/aptitudeRepository';
import db from '../config/db';

export class AptitudeService {
  async createQuestion(data: CreateQuestionDTO) {
    if (!data.title || !data.questionText) {
      return { success: false, error: 'Title and question text are required', code: 'INVALID_INPUT' };
    }
    if (!data.options || data.options.length < 2) {
      return { success: false, error: 'At least 2 options are required', code: 'INVALID_INPUT' };
    }

    const hasCorrect = data.options.some((opt) => opt.isCorrect);
    if (!hasCorrect) {
      return { success: false, error: 'At least one option must be marked as correct', code: 'INVALID_INPUT' };
    }

    try {
      const question = await aptitudeRepository.createQuestion(data);
      return { success: true, data: question };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to create question', code: 'SERVER_ERROR' };
    }
  }

  async createTest(data: CreateTestDTO) {
    if (!data.title || !data.slug) {
      return { success: false, error: 'Title and slug are required', code: 'INVALID_INPUT' };
    }

    try {
      const testObj = await aptitudeRepository.createTest(data);
      return { success: true, data: testObj };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to create test', code: 'SERVER_ERROR' };
    }
  }

  async getTestForCandidate(testIdOrSlug: string) {
    try {
      const testObj = await aptitudeRepository.getTestForCandidate(testIdOrSlug, { publicOnly: true });
      if (!testObj) {
        return { success: false, error: 'Test not found', code: 'NOT_FOUND' };
      }
      return { success: true, data: testObj };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to fetch test', code: 'SERVER_ERROR' };
    }
  }

  async startCandidateAttempt(testId: string, userId: string) {
    try {
      const testObj = await aptitudeRepository.getTestForCandidate(testId, { publicOnly: true });
      if (!testObj) {
        return { success: false, error: 'Test not found', code: 'NOT_FOUND' };
      }

      // Enforce maxAttempts / allowRetake policy
      const maxAttempts = Number(testObj.maxAttempts) || 1;
      const allowRetake = Boolean(testObj.allowRetake);

      // Expire abandoned attempts before counting attempts. This keeps a
      // candidate from receiving a fresh attempt merely because the browser
      // never sent the final auto-submit request.
      await db.raw(
        `UPDATE aptitude_attempts
         SET status = 'TIMED_OUT', "completedAt" = NOW()
         WHERE "testId" = ? AND "userId" = ? AND status = 'IN_PROGRESS'
           AND "startedAt" + (? * INTERVAL '1 minute') <= NOW()`,
        [testObj.id, userId, Number(testObj.durationMinutes) || 0]
      );

      const { rows: completedAttempts } = await db.raw(
        `SELECT COUNT(*)::int as count FROM aptitude_attempts
         WHERE "testId" = ? AND "userId" = ? AND status IN ('COMPLETED', 'TIMED_OUT')`,
        [testObj.id, userId]
      );
      const completedCount = completedAttempts[0]?.count || 0;

      const allowedAttempts = allowRetake ? maxAttempts : 1;
      if (completedCount >= allowedAttempts) {
        return {
          success: false,
          error: `Maximum attempts reached (${allowedAttempts}). Retakes are not allowed for this assessment.`,
          code: 'MAX_ATTEMPTS_REACHED',
        };
      }

      const attempt = await aptitudeRepository.startTestAttempt({ testId: testObj.id, userId });
      return {
        success: true,
        data: {
          attempt,
          test: testObj,
        },
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to start attempt', code: 'SERVER_ERROR' };
    }
  }

  async submitQuestionAnswer(attemptId: string, userId: string, questionId: string, selectedOptionId: string) {
    try {
      const response = await aptitudeRepository.submitQuestionResponse({
        attemptId,
        userId,
        questionId,
        selectedOptionId,
      });
      return { success: true, data: response };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to submit response', code: 'SERVER_ERROR' };
    }
  }

  async finishCandidateAttempt(attemptId: string, userId: string) {
    try {
      const result = await aptitudeRepository.completeTestAttempt(attemptId, userId);
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to complete attempt', code: 'SERVER_ERROR' };
    }
  }

  async listQuestions() {
    try {
      const questions = await aptitudeRepository.listQuestions();
      return { success: true, data: questions };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to fetch questions', code: 'SERVER_ERROR' };
    }
  }

  async updateQuestion(id: string, data: Partial<CreateQuestionDTO>) {
    try {
      const result = await aptitudeRepository.updateQuestion(id, data);
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to update question', code: 'SERVER_ERROR' };
    }
  }

  async deleteQuestion(id: string) {
    try {
      const result = await aptitudeRepository.deleteQuestion(id);
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to delete question', code: 'SERVER_ERROR' };
    }
  }

  async deleteTest(id: string) {
    try {
      const result = await aptitudeRepository.deleteTest(id);
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to delete test', code: 'SERVER_ERROR' };
    }
  }

  async toggleTestPublish(id: string, isPublic: boolean) {
    try {
      const result = await aptitudeRepository.toggleTestPublish(id, isPublic);
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to toggle test visibility', code: 'SERVER_ERROR' };
    }
  }

  async updateTest(id: string, data: Partial<CreateTestDTO>) {
    try {
      const testObj = await aptitudeRepository.updateTest(id, data);
      return { success: true, data: testObj };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to update test', code: 'SERVER_ERROR' };
    }
  }

  async regradeTestSubmissions(testId: string) {
    try {
      const result = await aptitudeRepository.regradeTest(testId);
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to regrade test submissions', code: 'SERVER_ERROR' };
    }
  }

  async listTests(filters: { isPublicOnly?: boolean; status?: string }) {
    try {
      const tests = await aptitudeRepository.listTests(filters);
      return { success: true, data: tests };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to fetch tests', code: 'SERVER_ERROR' };
    }
  }

  async getAttemptAnalysis(testIdOrSlug: string, userId: string) {
    try {
      const result = await aptitudeRepository.getAttemptAnalysis(testIdOrSlug, userId);
      if (!result) {
        return { success: false, error: 'Test not found', code: 'NOT_FOUND' };
      }
      if (!result.attempt) {
        return { success: false, error: 'No completed attempt found for this test', code: 'NO_ATTEMPT' };
      }
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to fetch analysis', code: 'SERVER_ERROR' };
    }
  }
}

export const aptitudeService = new AptitudeService();
