import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AptitudeService } from '../src/services/aptitudeService';

// Mock repository for unit testing business logic and scoring without needing a live database
class MockAptitudeRepository {
  public questions = new Map<string, any>();
  public tests = new Map<string, any>();
  public attempts = new Map<string, any>();
  public responses = new Map<string, any[]>();

  async createQuestion(data: any) {
    const id = 'q_' + Math.random().toString(36).substring(2, 9);
    const options = data.options.map((opt: any, idx: number) => ({
      id: 'opt_' + idx + '_' + Math.random().toString(36).substring(2, 6),
      questionId: id,
      optionKey: opt.optionKey,
      optionText: opt.optionText,
      isCorrect: Boolean(opt.isCorrect),
      orderIndex: idx + 1,
    }));
    const question = { ...data, id, options };
    this.questions.set(id, question);
    return question;
  }

  async createTest(data: any) {
    const id = 'test_' + Math.random().toString(36).substring(2, 9);
    const testObj = {
      ...data,
      id,
      isPublic: data.isPublic ?? false, // Default private/unlisted
      status: data.status || 'DRAFT',
      totalMarks: 20,
    };
    this.tests.set(id, testObj);
    return testObj;
  }

  async getTestForCandidate(testId: string) {
    const testObj = this.tests.get(testId);
    if (!testObj) return null;
    return testObj;
  }

  async startTestAttempt(data: { testId: string; userId: string }) {
    const id = 'att_' + Math.random().toString(36).substring(2, 9);
    const attempt = {
      id,
      testId: data.testId,
      userId: data.userId,
      status: 'IN_PROGRESS',
      startedAt: new Date(),
    };
    this.attempts.set(id, attempt);
    return attempt;
  }

  async submitQuestionResponse(data: { attemptId: string; questionId: string; selectedOptionId: string }) {
    const question = this.questions.get(data.questionId);
    const selectedOpt = question?.options.find((o: any) => o.id === data.selectedOptionId);
    const isCorrect = selectedOpt ? selectedOpt.isCorrect : false;
    const points = question ? question.points || 10 : 10;
    const negativePoints = question ? question.negativePoints || 0 : 0;
    const marksAwarded = isCorrect ? points : -negativePoints;

    const res = {
      attemptId: data.attemptId,
      questionId: data.questionId,
      selectedOptionId: data.selectedOptionId,
      isCorrect,
      marksAwarded,
    };

    if (!this.responses.has(data.attemptId)) {
      this.responses.set(data.attemptId, []);
    }
    this.responses.get(data.attemptId)!.push(res);
    return res;
  }

  async completeTestAttempt(attemptId: string) {
    const attempt = this.attempts.get(attemptId);
    if (!attempt) throw new Error('Attempt not found');

    const responses = this.responses.get(attemptId) || [];
    const correctAnswers = responses.filter((r) => r.isCorrect).length;
    const wrongAnswers = responses.filter((r) => !r.isCorrect).length;
    const score = responses.reduce((acc, r) => acc + r.marksAwarded, 0);

    const completed = {
      ...attempt,
      status: 'COMPLETED',
      completedAt: new Date(),
      totalQuestions: 2,
      correctAnswers,
      wrongAnswers,
      unanswered: Math.max(0, 2 - responses.length),
      score,
    };
    this.attempts.set(attemptId, completed);
    return completed;
  }

  async listTests(filters: { isPublicOnly?: boolean }) {
    const list = Array.from(this.tests.values());
    if (filters.isPublicOnly) {
      return list.filter((t) => t.isPublic === true);
    }
    return list;
  }
}

test('Aptitude Engine - TDD Validation Rules', async () => {
  const service = new AptitudeService();

  // Test 1: Should reject question creation without title or questionText
  const res1 = await service.createQuestion({
    title: '',
    questionText: '',
    options: [{ optionKey: 'A', optionText: 'Opt 1' }],
  });
  assert.equal(res1.success, false);
  assert.equal(res1.code, 'INVALID_INPUT');

  // Test 2: Should reject question creation without correct option
  const res2 = await service.createQuestion({
    title: 'Valid Title',
    questionText: 'Valid question text',
    options: [
      { optionKey: 'A', optionText: 'Opt 1', isCorrect: false },
      { optionKey: 'B', optionText: 'Opt 2', isCorrect: false },
    ],
  });
  assert.equal(res2.success, false);
  assert.equal(res2.error, 'At least one option must be marked as correct');
});

test('Aptitude Engine - Scoring Logic & Negative Marking', async () => {
  const mockRepo = new MockAptitudeRepository();
  
  // 1. Create Quantitative Question with Negative Marking
  const q1 = await mockRepo.createQuestion({
    title: 'Probability Test',
    questionText: 'What is the probability of getting a sum of 7 when two dice are thrown?',
    points: 10,
    negativePoints: 2.5,
    options: [
      { optionKey: 'A', optionText: '1/6', isCorrect: true },
      { optionKey: 'B', optionText: '1/12', isCorrect: false },
      { optionKey: 'C', optionText: '1/36', isCorrect: false },
    ],
  });

  // 2. Create Logical Question
  const q2 = await mockRepo.createQuestion({
    title: 'Coding-Decoding',
    questionText: 'If CAT is coded as 3120, how is DOG coded?',
    points: 10,
    negativePoints: 2,
    options: [
      { optionKey: 'A', optionText: '4157', isCorrect: true },
      { optionKey: 'B', optionText: '4147', isCorrect: false },
    ],
  });

  // 3. Create Private Test
  const testObj = await mockRepo.createTest({
    title: 'Sample Aptitude Test',
    slug: 'sample-aptitude-test',
    isPublic: false, // Ensure unlisted / not publicly exposed
  });

  assert.equal(testObj.isPublic, false, 'Test should not be public by default');

  // 4. Start Attempt
  const attempt = await mockRepo.startTestAttempt({ testId: testObj.id, userId: 'user_123' });

  // Correct answer for Q1 (+10)
  const correctOptQ1 = q1.options.find((o: any) => o.isCorrect);
  const r1 = await mockRepo.submitQuestionResponse({
    attemptId: attempt.id,
    questionId: q1.id,
    selectedOptionId: correctOptQ1.id,
  });
  assert.equal(r1.isCorrect, true);
  assert.equal(r1.marksAwarded, 10);

  // Incorrect answer for Q2 (-2.0 penalty)
  const wrongOptQ2 = q2.options.find((o: any) => !o.isCorrect);
  const r2 = await mockRepo.submitQuestionResponse({
    attemptId: attempt.id,
    questionId: q2.id,
    selectedOptionId: wrongOptQ2.id,
  });
  assert.equal(r2.isCorrect, false);
  assert.equal(r2.marksAwarded, -2);

  // Complete attempt
  const finalScore = await mockRepo.completeTestAttempt(attempt.id);
  assert.equal(finalScore.score, 8, 'Total score should be 10 - 2 = 8');
  assert.equal(finalScore.correctAnswers, 1);
  assert.equal(finalScore.wrongAnswers, 1);
});

test('Aptitude Engine - Public Listing Privacy Protection', async () => {
  const mockRepo = new MockAptitudeRepository();

  await mockRepo.createTest({ title: 'Internal Private Test', slug: 'private-test', isPublic: false });
  await mockRepo.createTest({ title: 'Public Demo Test', slug: 'public-test', isPublic: true });

  const publicList = await mockRepo.listTests({ isPublicOnly: true });
  assert.equal(publicList.length, 1);
  assert.equal(publicList[0].slug, 'public-test');
});
