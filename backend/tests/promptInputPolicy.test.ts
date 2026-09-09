import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCopiedProblemStatement } from '../src/services/prompt/promptInputPolicy';

test('Prompt input policy rejects a pasted problem statement', () => {
  const statement = `Write ONE prompt that converts each hotel booking enquiry into JSON.

Output valid JSON only with exactly these keys: guest_name, city, rooms, check_in, check_out.
Do not invent missing values; use null.`;

  assert.equal(isCopiedProblemStatement(statement, statement), true);
  assert.equal(isCopiedProblemStatement(statement.replace(/\s+/g, ' '), statement), true);
  assert.equal(isCopiedProblemStatement(`PE-02 — Hotel Booking Extractor\n\n${statement}\n\nExamples`, statement), true);
  assert.equal(
    isCopiedProblemStatement(
      'You are a hotel booking extraction assistant. Read the supplied JSON input, apply the reference date, and return only the five requested keys with null for missing values.',
      statement,
    ),
    false,
  );
});
