import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getContestAssessmentDeadline,
  getQuestionAssessmentLimit,
  getQuestionAssessmentDeadline,
} from '../src/services/assessment/assessmentTiming';

test('contest overrides take precedence over a question default', () => {
  assert.equal(getQuestionAssessmentLimit(12, 30), 12);
  assert.equal(getQuestionAssessmentLimit(null, 30), 30);
  assert.equal(getQuestionAssessmentLimit(undefined, null), null);
});

test('overall contest duration caps the scheduled contest window', () => {
  const contest = {
    startTime: '2026-09-09T10:00:00.000Z',
    endTime: '2026-09-09T14:00:00.000Z',
    duration: 90,
  };

  assert.equal(
    getContestAssessmentDeadline(contest)?.toISOString(),
    '2026-09-09T11:30:00.000Z',
  );
});

test('question deadline is bounded by section and contest deadlines', () => {
  const startedAt = new Date('2026-09-09T10:00:00.000Z');
  assert.equal(
    getQuestionAssessmentDeadline({
      startedAt,
      timeLimitMinutes: 60,
      sectionExpiresAt: '2026-09-09T10:20:00.000Z',
      contestDeadline: '2026-09-09T11:00:00.000Z',
    })?.toISOString(),
    '2026-09-09T10:20:00.000Z',
  );
  assert.equal(
    getQuestionAssessmentDeadline({
      startedAt,
      timeLimitMinutes: null,
      sectionExpiresAt: '2026-09-09T10:20:00.000Z',
      contestDeadline: '2026-09-09T11:00:00.000Z',
    })?.toISOString(),
    '2026-09-09T10:20:00.000Z',
  );
});
