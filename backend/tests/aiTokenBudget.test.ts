import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TokenBudgetLedger } from '../src/services/ai/tokenBudgetLedger';

test('token budget ledger reserves atomically and cannot oversubscribe', () => {
  const ledger = new TokenBudgetLedger(100);
  const first = ledger.reserve(70, 'request-1');
  assert.equal(first.ok, true);
  const second = ledger.reserve(40, 'request-2');
  assert.equal(second.ok, false);
  assert.equal(ledger.snapshot().reserved, 70);
});

test('token budget ledger is idempotent and settles/refunds reserved capacity', () => {
  const ledger = new TokenBudgetLedger(100);
  const first = ledger.reserve(60, 'request-1');
  assert.equal(first.ok, true);
  const duplicate = ledger.reserve(60, 'request-1');
  assert.deepEqual(duplicate, first);

  const settled = ledger.settle('request-1', 25);
  assert.equal(settled.ok, true);
  assert.deepEqual(ledger.snapshot(), { budget: 100, used: 25, reserved: 0, remaining: 75 });

  const next = ledger.reserve(75, 'request-2');
  assert.equal(next.ok, true);
  assert.equal(ledger.release('request-2').ok, true);
  assert.deepEqual(ledger.snapshot(), { budget: 100, used: 25, reserved: 0, remaining: 75 });
});

test('token budget ledger rejects settlement above reservation', () => {
  const ledger = new TokenBudgetLedger(20);
  assert.equal(ledger.reserve(10, 'request-1').ok, true);
  const settled = ledger.settle('request-1', 11);
  assert.equal(settled.ok, false);
  assert.equal(ledger.snapshot().used, 0);
  assert.equal(ledger.snapshot().reserved, 10);
});
