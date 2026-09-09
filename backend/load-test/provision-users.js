/**
 * Pre-provision test users for k6 load testing.
 * Run this ONCE before starting the load test.
 *
 * Usage:
 *   node provision-users.js
 *   node provision-users.js --count 500
 *   node provision-users.js --base-url https://your-api.com
 */

const BASE_URL = process.env.BASE_URL || 'http://nnixi70owzyzfiomblalf97w.195.35.7.46.sslip.io';
const COUNT = parseInt(process.argv.find((a) => a.startsWith('--count'))?.split('=')[1] || process.env.TEST_USER_COUNT || '200', 10);
const PASSWORD = 'LoadTest1x';  // meets: uppercase, lowercase, digit, ≥8 chars
const CONCURRENCY = 10;         // parallel registration requests

async function createUser(i) {
  const username = `loaduser${i}`;
  const email = `loaduser${i}@loadtest.local`;
  try {
    const res = await fetch(`${BASE_URL}/api/portal/auth/jwt/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, username, password: PASSWORD, confirmPassword: PASSWORD }),
    });
    const body = await res.json();
    if (res.ok && body.success) {
      return { i, status: 'created' };
    }
    // 409 = already exists — that's fine
    if (res.status === 409) {
      return { i, status: 'exists' };
    }
    return { i, status: 'error', detail: body.message || res.status };
  } catch (err) {
    return { i, status: 'error', detail: err.message };
  }
}

async function main() {
  console.log(`\n🧪 Provisioning ${COUNT} test users on ${BASE_URL}\n`);

  let created = 0, existed = 0, failed = 0;

  // Process in batches
  for (let start = 1; start <= COUNT; start += CONCURRENCY) {
    const batch = [];
    for (let j = start; j < start + CONCURRENCY && j <= COUNT; j++) {
      batch.push(createUser(j));
    }
    const results = await Promise.all(batch);
    for (const r of results) {
      if (r.status === 'created') created++;
      else if (r.status === 'exists') existed++;
      else { failed++; console.warn(`  ⚠ User ${r.i}: ${r.detail}`); }
    }
    if (start % 50 === 1 || start + CONCURRENCY > COUNT) {
      console.log(`  Progress: ${Math.min(start + CONCURRENCY - 1, COUNT)}/${COUNT}  (created=${created} existed=${existed} failed=${failed})`);
    }
  }

  console.log(`\n✅ Done: ${created} created, ${existed} already existed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main();
