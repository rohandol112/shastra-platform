import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryRunResultStore } from '../src/services/external/redisService';

test('in-memory run result store preserves idempotent pending runs', async () => {
  const store = new InMemoryRunResultStore();
  const pending = { userId: 'user-1', status: 'PENDING', result: null };

  assert.equal(await store.setnxRunResult('run-1', pending, 600), true);
  assert.equal(await store.setnxRunResult('run-1', { ...pending, userId: 'user-2' }, 600), false);
  assert.deepEqual(await store.getRunResult('run-1'), pending);
});

test('in-memory run result store replaces a pending result and honors expired entries', async () => {
  const store = new InMemoryRunResultStore();

  await store.setnxRunResult('run-2', { status: 'PENDING' }, 600);
  await store.setRunResult('run-2', { status: 'DONE', result: { status: 'ACCEPTED' } }, 600);
  assert.deepEqual(await store.getRunResult('run-2'), {
    status: 'DONE',
    result: { status: 'ACCEPTED' },
  });

  await store.setRunResult('expired', { status: 'DONE' }, 0);
  assert.equal(await store.getRunResult('expired'), null);
});
