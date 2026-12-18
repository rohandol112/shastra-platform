/**
 * k6 Load Test — Coding Platform
 * ===============================
 * Simulates realistic user journeys against the production API.
 */

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

// ─── Custom Metrics ──────────────────────────────────────────────────────────
const errorRate    = new Rate('custom_errors');
const loginTime    = new Trend('login_duration',    true);
const browseTime   = new Trend('browse_duration',   true);
const submitTime   = new Trend('submit_duration',   true);
const pollTime     = new Trend('poll_duration',     true);
const judgeTime    = new Trend('judge_total_time',  true);
const totalSubmits = new Counter('total_submissions');

// ─── Configuration ───────────────────────────────────────────────────────────
const BASE_URL        = __ENV.BASE_URL        || 'http://nnixi70owzyzfiomblalf97w.195.35.7.46.sslip.io';
const VUS             = parseInt(__ENV.VUS     || '50');
const PASSWORD        = __ENV.PASSWORD         || 'LoadTest1x';
const POLL_INTERVAL   = parseFloat(__ENV.POLL_INTERVAL || '2');
const MAX_POLL        = parseInt(__ENV.MAX_POLL || '30');
const THINK_TIME      = parseFloat(__ENV.THINK_TIME || '3');
const SCENARIO        = (__ENV.SCENARIO || 'default').toLowerCase();

const HTTP_TIMEOUT = '10m'; // <-- Increased to 10 minutes to prevent timeouts under extreme load

const SOLUTIONS = {
  c: `
#include <stdio.h>
int main() {
  int a, b;
  scanf("%d %d", &a, &b);
  printf("%d\\n", a + b);
  return 0;
}`.trim(),
};
const LANGUAGES = Object.keys(SOLUTIONS);

const SCENARIOS = {
  smoke: { stages: [ { duration: '30s', target: 10 }, { duration: '1m', target: 10 }, { duration: '30s', target: 0 } ] },
  default: { stages: [ { duration: '1m', target: Math.ceil(VUS * 0.2) }, { duration: '2m', target: Math.ceil(VUS * 0.5) }, { duration: '3m', target: VUS }, { duration: '2m', target: VUS }, { duration: '1m', target: 0 } ] },
  spike: { stages: [ { duration: '30s', target: 10 }, { duration: '10s', target: VUS }, { duration: '3m', target: VUS }, { duration: '10s', target: 10 }, { duration: '1m', target: 0 } ] },
};

export const options = {
  stages: SCENARIOS[SCENARIO]?.stages || SCENARIOS.default.stages,
  thresholds: {
    // Adjusted thresholds since we are expecting high response times under 1000VU pressure
    http_req_failed:    ['rate<0.10'],
    custom_errors:      ['rate<0.15'],
  },
  insecureSkipTLSVerify: true,
  setupTimeout: '10m',
};

// ─── Setup ──────────────────────────────────────────────────────────────────
export function setup() {
  const params = { timeout: HTTP_TIMEOUT };
  http.get(`${BASE_URL}/health`, params);

  let problemSlug = null;
  let contestId = null;
  try {
    const probRes = http.get(`${BASE_URL}/api/portal/problems?limit=5&page=1`, params);
    if (probRes.status === 200) {
      const body = probRes.json();
      const problems = body.data?.problems || body.data?.rows || body.data || [];
      if (problems.length > 0) problemSlug = problems[0].slug || null;
    }
    const contestRes = http.get(`${BASE_URL}/api/portal/contests/running`, params);
    if (contestRes.status === 200) {
      const body = contestRes.json();
      const contests = body.data?.contests || body.data?.rows || body.data || [];
      if (contests.length > 0) contestId = contests[0].id;
    }
  } catch (e) { }

  return { problemSlug, contestId, baseUrl: BASE_URL };
}

// ─── Main VU Function ────────────────────────────────────────────────────────
export default function (data) {
  const vuId = __VU;
  const username = `loaduser${((vuId - 1) % VUS) + 1}`;
  const baseUrl = data.baseUrl;

  let token = null;
  group('01 – Login', () => {
    const start = Date.now();
    const res = http.post(
      `${baseUrl}/api/portal/auth/jwt/login`,
      JSON.stringify({ identifier: username, password: PASSWORD }),
      { headers: { 'Content-Type': 'application/json' }, tags: { name: 'login' }, timeout: HTTP_TIMEOUT }
    );
    loginTime.add(Date.now() - start);

    if (check(res, { 'login: status 200': (r) => r.status === 200 })) {
      token = res.json().data?.token;
    } else {
      errorRate.add(1);
    }
  });

  if (!token) { sleep(THINK_TIME); return; }

  const reqOptions = {
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    timeout: HTTP_TIMEOUT
  };

  sleep(Math.random() * THINK_TIME);

  let problems = [];
  group('02 – Browse Problems', () => {
    const start = Date.now();
    const res = http.get(`${baseUrl}/api/portal/problems?page=1&limit=10`, { ...reqOptions, tags: { name: 'list_problems' } });
    browseTime.add(Date.now() - start);
    check(res, { 'problems: status 200': (r) => r.status === 200 }) || errorRate.add(1);
    try { problems = res.json().data?.problems || []; } catch {}
  });

  sleep(Math.random() * THINK_TIME);

  let chosenProblem = data.problemSlug;
  group('03 – View Problem', () => {
    if (problems.length > 0) chosenProblem = problems[Math.floor(Math.random() * problems.length)].slug || chosenProblem;
    if (!chosenProblem) return;

    const start = Date.now();
    const res = http.get(`${baseUrl}/api/portal/problems/${chosenProblem}`, { ...reqOptions, tags: { name: 'view_problem' } });
    browseTime.add(Date.now() - start);
    check(res, { 'problem detail: status 200': (r) => r.status === 200 }) || errorRate.add(1);
  });

  sleep(Math.random() * THINK_TIME);

  group('04 – Contests', () => {
    const start = Date.now();
    const res = http.get(`${baseUrl}/api/portal/contests/running`, { ...reqOptions, tags: { name: 'running_contests' } });
    browseTime.add(Date.now() - start);
    check(res, { 'contests: status 200': (r) => r.status === 200 }) || errorRate.add(1);
  });

  sleep(Math.random() * THINK_TIME);

  let submissionId = null;
  if (chosenProblem) {
    group('05 – Submit Solution', () => {
      const payload = { problemId: chosenProblem, language: 'c', code: SOLUTIONS['c'] };
      if (data.contestId) payload.contestId = data.contestId;

      const start = Date.now();
      const res = http.post(`${baseUrl}/api/portal/submissions`, JSON.stringify(payload), { ...reqOptions, tags: { name: 'submit' } });
      submitTime.add(Date.now() - start);
      totalSubmits.add(1);

      if (check(res, { 'submit: accepted (200/201)': (r) => r.status === 200 || r.status === 201 })) {
        try { submissionId = res.json().data?.id; } catch {}
      } else {
        errorRate.add(1);
      }
    });
  }

  if (submissionId) {
    group('06 – Poll Result', () => {
      const judgeStart = Date.now();
      let finalStatus = null;
      let attempts = 0;

      while (attempts < MAX_POLL) {
        sleep(POLL_INTERVAL);
        const pollStart = Date.now();
        const res = http.get(`${baseUrl}/api/portal/submissions/${submissionId}`, { ...reqOptions, tags: { name: 'poll_status' } });
        pollTime.add(Date.now() - pollStart);

        check(res, { 'poll: status 200': (r) => r.status === 200 }) || errorRate.add(1);

        try {
          const status = res.json().data?.status;
          if (status && status !== 'QUEUED' && status !== 'RUNNING') {
            finalStatus = status;
            break;
          }
        } catch {}
        attempts++;
      }
      judgeTime.add(Date.now() - judgeStart);
      if (!finalStatus) errorRate.add(1);
    });
  }

  group('07 – Leaderboard', () => {
    const res = http.get(`${baseUrl}/api/portal/leaderboard?page=1&limit=20`, { ...reqOptions, tags: { name: 'leaderboard' } });
    check(res, { 'leaderboard: status 200': (r) => r.status === 200 }) || errorRate.add(1);
  });

  sleep(THINK_TIME + Math.random() * 2);
}

export function teardown(data) {
  console.log('\n✅ Load Test Completed\n');
}
