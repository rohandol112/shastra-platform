/**
 * Pure Node.js Load Test
 * =======================
 * Simulates user journeys using native Node.js fetch and Promise.all.
 *
 * Usage:
 *   node node-load-test.js
 */

const BASE_URL = process.env.BASE_URL || 'http://nnixi70owzyzfiomblalf97w.195.35.7.46.sslip.io';
const VUS = parseInt(process.env.VUS || '10', 10); // Number of concurrent users
const DURATION = parseInt(process.env.DURATION || '60', 10); // Duration in seconds
const PASSWORD = process.env.PASSWORD || 'LoadTest1x';
const POLL_INTERVAL = 2000;
const MAX_POLL = 15;

const SAMPLE_CODE = `
#include <stdio.h>
int main() {
  int a, b;
  scanf("%d %d", &a, &b);
  printf("%d\\n", a + b);
  return 0;
}
`.trim();

const metrics = {
  errors: 0,
  logins: 0,
  submissions: 0,
  polls: 0,
  completedJudges: 0,
};

let problemSlug = null;
let isRunning = true;

async function setup() {
  console.log(`🔍 Checking API health at ${BASE_URL}...`);
  try {
    const res = await fetch(`${BASE_URL}/health`);
    if (!res.ok) throw new Error('Health check failed');
    console.log('✅ API is healthy.');

    const probRes = await fetch(`${BASE_URL}/api/portal/problems?limit=5`);
    const probData = await probRes.json();
    const problems = probData.data?.problems || probData.data?.rows || probData.data || [];
    if (problems.length > 0) {
      problemSlug = problems[0].slug || problems[0].id;
      console.log(`📋 Will submit to problem: ${problemSlug}`);
    } else {
      console.warn('⚠ No problems found. Submissions might fail.');
    }
  } catch (err) {
    console.error('❌ Setup failed:', err.message);
    process.exit(1);
  }
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function simulateUser(vuId) {
  const username = `loaduser${vuId}`;

  while (isRunning) {
    try {
      // 1. Login
      const loginRes = await fetch(`${BASE_URL}/api/portal/auth/jwt/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: username, password: PASSWORD }),
      });
      const loginData = await loginRes.json();
      if (!loginRes.ok || !loginData.success) {
        metrics.errors++;
        await sleep(2000);
        continue;
      }
      metrics.logins++;
      const token = loginData.data.token;
      const headers = {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      };

      // 2. Browse Problems
      await fetch(`${BASE_URL}/api/portal/problems?page=1&limit=10`, { headers });

      if (!problemSlug) {
        await sleep(2000);
        continue;
      }

      // 3. Submit
      const submitRes = await fetch(`${BASE_URL}/api/portal/submissions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          problemId: problemSlug,
          language: 'c',
          code: SAMPLE_CODE,
        }),
      });
      const submitData = await submitRes.json();
      if (!submitRes.ok || !submitData.success) {
        metrics.errors++;
        await sleep(2000);
        continue;
      }
      metrics.submissions++;
      const submissionId = submitData.data?.id;

      // 4. Poll
      if (submissionId) {
        let attempts = 0;
        let finished = false;
        while (attempts < MAX_POLL && isRunning) {
          await sleep(POLL_INTERVAL);
          const pollRes = await fetch(`${BASE_URL}/api/portal/submissions/${submissionId}`, { headers });
          const pollData = await pollRes.json();
          metrics.polls++;
          
          const status = pollData.data?.status;
          if (status && status !== 'QUEUED' && status !== 'RUNNING') {
            metrics.completedJudges++;
            finished = true;
            break;
          }
          attempts++;
        }
        if (!finished) metrics.errors++; // Timeout
      }

      // Think time before next loop
      await sleep(2000 + Math.random() * 2000);

    } catch (err) {
      metrics.errors++;
      await sleep(2000);
    }
  }
}

async function main() {
  await setup();
  console.log(`\n🚀 Starting Node.js Load Test (${VUS} concurrent users, ${DURATION} seconds)\n`);

  // Start VUs
  const promises = [];
  for (let i = 1; i <= VUS; i++) {
    promises.push(simulateUser(i));
    // Stagger starts
    await sleep(Math.random() * 500);
  }

  // Timer to stop
  setTimeout(() => {
    isRunning = false;
    console.log('\n🛑 Stopping test...\n');
  }, DURATION * 1000);

  // Wait for all to finish their current loop
  await Promise.all(promises);

  console.log('╔══════════════════════════════════════════╗');
  console.log('║           Node.js Load Test Results      ║');
  console.log('╠══════════════════════════════════════════╣');
  console.log(`║  Total Logins:         ${metrics.logins.toString().padEnd(17)} ║`);
  console.log(`║  Total Submissions:    ${metrics.submissions.toString().padEnd(17)} ║`);
  console.log(`║  Completed Judgements: ${metrics.completedJudges.toString().padEnd(17)} ║`);
  console.log(`║  Total API Polls:      ${metrics.polls.toString().padEnd(17)} ║`);
  console.log(`║  Errors / Timeouts:    ${metrics.errors.toString().padEnd(17)} ║`);
  console.log('╚══════════════════════════════════════════╝');
}

main();
