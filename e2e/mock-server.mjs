import http from "node:http";
const T = Date.now(),
  iso = (m) => new Date(T + m * 60000).toISOString();
const user = {
  id: "u1",
  username: "asha",
  email: "asha@example.com",
  firstName: "Asha",
  lastName: "Rao",
  role: "ADMIN",
  isActive: true,
  isVerified: true,
  createdAt: "2026-01-05T00:00:00Z",
  lastLoginAt: iso(-60),
  gender: "FEMALE",
  collegeId: "c1",
  uid: null,
  phone: null,
  _count: { submissions: 7, contestParticipations: 2 },
};
const prob = (i, d) => ({
  id: "p" + i,
  problemId: "p" + i,
  title: ["Two Sum", "Graph Walk", "Segment Trees"][i - 1],
  slug: ["two-sum", "graph-walk", "segment-trees"][i - 1],
  difficulty: d,
  tags: ["array", "math"],
  timeLimit: 2000,
  memoryLimit: 262144,
  createdAt: "2026-02-01T00:00:00Z",
  totalSubmissions: 40,
  acceptedCount: 20,
  acceptanceRate: 50,
  isSolved: i === 1,
  isPublic: i !== 3,
  statement: "Add two numbers.",
  inputFormat: "a b",
  outputFormat: "sum",
  constraints: "1<=a<=9",
  examples: [{ input: "1 2", output: "3" }],
  hints: "",
  sampleTestCases: [{ id: "s1", input: "1 2", expectedOutput: "3", orderIndex: 0 }],
  hasEditorial: false,
  hintsAvailable: 0,
  userSolved: false,
  userAttempts: 0,
  type: "STANDARD",
  points: 100,
  bonusPoints: 0,
  orderIndex: i,
  solvedCount: 3,
  _count: { submissions: 40 },
  testCases: [
    { id: "t1", input: "1 2", expectedOutput: "3", isHidden: false, points: 10, orderIndex: 0 },
  ],
});
const probs = [prob(1, "EASY"), prob(2, "MEDIUM"), prob(3, "HARD")];
const con = (i, status, a, b) => ({
  id: "k" + i,
  title: "Contest " + i,
  slug: "contest-" + i,
  description: "Round " + i,
  startTime: iso(a),
  endTime: iso(b),
  duration: 120,
  type: "PUBLIC",
  status,
  participantCount: 12,
  problemCount: 3,
  assessmentMode: "LEGACY",
  isPublic: true,
  _count: { problems: 3, participants: 12 },
});
const cons = [
  con(1, "RUNNING", -30, 600),
  con(2, "SCHEDULED", 3000, 3120),
  con(3, "ENDED", -9000, -8880),
  con(4, "DRAFT", 9000, 9120),
];
const detail = (s) => {
  const c = cons.find((x) => x.slug === s || x.id === s) || cons[0];
  return {
    ...c,
    rules: "Be fair",
    prizes: null,
    problems: probs.map((p) => ({ ...p, id: "cp" + p.id, contestId: c.id, problem: p })),
    isRegistered: true,
    isFinished: false,
    userRank: 2,
    userScore: 200,
  };
};
const sub = (i, st) => ({
  id: "sub" + i,
  problemId: "p1",
  userId: "u1",
  language: "python",
  status: st,
  score: 100,
  runtime: 12,
  memory: 2048,
  executionTime: 12,
  memoryUsed: 2048,
  createdAt: iso(-100 * i),
  code: "print(3)",
  testCasesPassed: 1,
  totalTestCases: 1,
  problem: { id: "p1", title: "Two Sum", slug: "two-sum", difficulty: "EASY" },
  user: {
    id: "u1",
    username: "asha",
    email: "asha@example.com",
    firstName: "Asha",
    lastName: "Rao",
  },
  contest: null,
  testCaseResults: [],
});
const subs = [sub(1, "ACCEPTED"), sub(2, "WRONG_ANSWER")];
const pag = (n) => ({ page: 1, limit: 50, total: n, totalPages: 1 });
const opt = [1, 2, 3, 4].map((i) => ({
  id: "o" + i,
  questionId: "q1",
  optionKey: "ABCD"[i - 1],
  optionText: "Option " + i,
  orderIndex: i - 1,
  isCorrect: i === 2,
}));
const q = {
  id: "q1",
  questionId: "q1",
  title: "Ratio",
  questionText: "What is 2:4?",
  category: "QUANTITATIVE",
  difficulty: "EASY",
  points: 10,
  negativePoints: 2,
  marks: 10,
  negativeMarks: 2,
  orderIndex: 0,
  explanation: "Half",
  imageMediaId: null,
  options: opt,
  selectedOptionId: "o2",
  isCorrect: true,
  marksAwarded: 10,
  createdAt: "2026-03-01T00:00:00Z",
};
const test = {
  id: "a1",
  title: "Aptitude One",
  slug: "apt-1",
  description: "Basics",
  durationMinutes: 30,
  totalMarks: 10,
  isPublic: true,
  status: "PUBLISHED",
  createdAt: "2026-03-01T00:00:00Z",
  questionIds: ["q1"],
  questions: [q],
  allowRetake: false,
  maxAttempts: 1,
};
const sect = (k, i) => ({
  id: "x" + i,
  contestId: "k1",
  kind: k,
  title: k + " round",
  instructions: null,
  orderIndex: i,
  durationMinutes: 30,
  totalMarks: 100,
  questionCount: 1,
  problemCount: 3,
  status: "NOT_STARTED",
  startedAt: null,
  expiresAt: null,
  score: null,
  isEnabled: true,
  problems: [],
  questions: [],
});
const rep = {
  id: "r1",
  similarity: 0.91,
  fingerprintScore: 0.9,
  embeddingScore: 0.8,
  status: "PENDING",
  detectedAt: iso(-500),
  problemId: "p1",
  problemTitle: "Two Sum",
  problemSlug: "two-sum",
  contestId: "k3",
  userAId: "u1",
  userA: "asha",
  userBId: "u2",
  userB: "dev",
  matchedLines: 4,
  submissionAId: "s1",
  submissionBId: "s2",
  matchedLinesA: [1],
  matchedLinesB: [1],
  codeA: "print(1)",
  codeB: "print(1)",
  languageA: "python",
  languageB: "python",
  reviewedBy: null,
  reviewedAt: null,
};
const ps = {
  id: "p1",
  title: "Two Sum",
  slug: "two-sum",
  difficulty: "EASY",
  attempts: 5,
  solved: 3,
  accuracy: 60,
  points: 100,
  attempted: 5,
  solvedCount: 3,
};
const R = [
  ["POST", "/portal/auth/jwt/login", () => ({ user, token: "tok" })],
  ["GET", "/portal/auth/jwt/profile", () => user],
  [
    "GET",
    "/portal/users/me",
    () => ({
      ...user,
      statistics: {
        totalSubmissions: 12,
        acceptedSubmissions: 8,
        problemsSolved: 10,
        contestsParticipated: 2,
        acceptanceRate: 66.7,
      },
      recentSubmissions: subs,
    }),
  ],
  [
    "GET",
    "/portal/users/me/activity",
    () => ({ activity: [{ date: "2026-12-20", submissions: 3, accepted: 2 }] }),
  ],
  [
    "GET",
    "/portal/users/me/rank",
    () => ({ globalRank: 4, totalUsers: 90, score: 500, problemsSolved: 10, percentile: 95 }),
  ],
  ["GET", "/portal/problems", () => ({ problems: probs, pagination: pag(3) })],
  ["GET", "/portal/problems/tags", () => ({ tags: [{ tag: "array", count: 3 }] })],
  ["GET", "/portal/problems/solved", () => ({ count: 1, problemIds: ["p1"] })],
  ["GET", /^\/portal\/problems\/([^/]+)$/, () => probs[0]],
  ["GET", "/portal/contests", () => ({ contests: cons, pagination: pag(4) })],
  [
    "GET",
    "/portal/contests/my",
    () => ({ contests: [{ ...cons[0], rank: 2, score: 200 }], pagination: pag(1) }),
  ],
  [
    "GET",
    /^\/portal\/contests\/([^/]+)\/leaderboard$/,
    () => ({
      leaderboard: [1, 2, 3, 4].map((r) => ({
        rank: r,
        user: { id: "u" + r, username: "user" + r, firstName: null, lastName: null },
        score: 500 - r * 50,
        penalty: 10,
        problemsSolved: 3,
        lastSubmissionAt: iso(-5),
      })),
      pagination: pag(4),
    }),
  ],
  [
    "GET",
    /^\/portal\/contests\/([^/]+)\/sections$/,
    () => ({ contest: cons[0], sections: [sect("CODING", 0), sect("APTITUDE", 1)] }),
  ],
  [
    "POST",
    /\/sections\/[^/]+\/(start|open)$/,
    () => ({
      attemptId: "at1",
      section: sect("APTITUDE", 1),
      status: "IN_PROGRESS",
      startedAt: iso(0),
      expiresAt: iso(30),
      questions: [{ ...q, selectedOptionId: null }],
      problems: [],
    }),
  ],
  [
    "GET",
    /^\/portal\/contests\/([^/]+)\/sections\/[^/]+/,
    () => ({
      attemptId: "at1",
      section: sect("APTITUDE", 1),
      status: "IN_PROGRESS",
      startedAt: iso(0),
      expiresAt: iso(30),
      questions: [{ ...q, selectedOptionId: null }],
    }),
  ],
  ["GET", /^\/portal\/contests\/([^/]+)$/, (m) => detail(m[1])],
  ["GET", "/portal/submissions/my", () => ({ submissions: subs, pagination: pag(2) })],
  ["GET", "/portal/aptitude/tests", () => [test]],
  [
    "GET",
    /^\/portal\/aptitude\/tests\/[^/]+\/analysis$/,
    () => ({
      test,
      attempt: {
        id: "z",
        score: 10,
        correctAnswers: 1,
        wrongAnswers: 0,
        unanswered: 0,
        totalQuestions: 1,
        completedAt: "2026-12-01T00:10:00Z",
        createdAt: "2026-12-01T00:00:00Z",
      },
      questions: [q],
    }),
  ],
  ["GET", /^\/portal\/aptitude\/tests\/[^/]+$/, () => test],
  [
    "GET",
    "/dashboard/analytics/dashboard",
    () => ({
      users: { total: 90, active: 80 },
      problems: { total: 3, published: 2 },
      contests: { total: 4, active: 1 },
      submissions: { total: 400, today: 9 },
      recentUsers: [
        {
          id: "u1",
          username: "asha",
          email: "asha@example.com",
          createdAt: "2026-01-05T00:00:00Z",
        },
      ],
      popularProblems: [
        { id: "p1", title: "Two Sum", slug: "two-sum", _count: { submissions: 40 } },
      ],
      upcomingContests: [{ id: "k2", title: "Contest 2", startTime: iso(3000) }],
    }),
  ],
  [
    "GET",
    "/dashboard/users",
    () => ({
      users: [user, { ...user, id: "u2", username: "dev", role: "USER" }],
      pagination: pag(2),
    }),
  ],
  ["GET", "/dashboard/problems", () => ({ problems: probs, pagination: pag(3) })],
  ["GET", /^\/dashboard\/problems\/[^/]+\/testcases$/, () => ({ testCases: probs[0].testCases })],
  ["GET", /^\/dashboard\/problems\/[^/]+$/, () => probs[0]],
  ["GET", "/dashboard/contests", () => ({ contests: cons, pagination: pag(4) })],
  [
    "GET",
    /^\/dashboard\/contests\/[^/]+\/analysis\/students$/,
    () => ({ contest: cons[2], students: [] }),
  ],
  [
    "GET",
    /^\/dashboard\/contests\/[^/]+\/analysis$/,
    () => ({
      contest: cons[2],
      sections: [
        {
          sectionId: "x0",
          kind: "APTITUDE",
          title: "Aptitude",
          totalMarks: 10,
          studentsEntered: 5,
          studentsFinished: 5,
          completionRate: 100,
          avgScore: 6,
          maxScore: 10,
          minScore: 0,
          topics: [
            {
              topic: "QUANT",
              questionCount: 1,
              servedTo: 5,
              answered: 5,
              correct: 3,
              wrong: 2,
              unanswered: 0,
              accuracy: 60,
            },
          ],
          questions: [],
          problems: [],
        },
      ],
      weakestTopics: [],
    }),
  ],
  ["GET", /^\/dashboard\/contests\/[^/]+\/sections$/, () => [sect("CODING", 0)]],
  ["GET", /^\/dashboard\/contests\/([^/]+)$/, (m) => detail(m[1])],
  ["GET", "/dashboard/aptitude/questions", () => [q]],
  ["GET", "/dashboard/aptitude/tests", () => [test]],
  [
    "GET",
    "/dashboard/submissions",
    () => ({ submissions: subs, total: 2, page: 1, totalPages: 1 }),
  ],
  ["GET", /^\/dashboard\/submissions\/[^/]+$/, () => subs[0]],
  [
    "GET",
    "/dashboard/plagiarism/contests",
    () => ({
      contests: [
        {
          ...cons[2],
          reportCount: 1,
          pendingCount: 1,
          confirmedCount: 0,
          lastDetectedAt: iso(-500),
        },
      ],
    }),
  ],
  ["GET", /^\/dashboard\/plagiarism\/contests\/[^/]+\/reports$/, () => ({ reports: [rep] })],
  ["GET", /^\/dashboard\/plagiarism\/reports\/[^/]+$/, () => rep],
  [
    "GET",
    "/dashboard/colleges",
    () => ({
      colleges: [
        {
          id: "c1",
          name: "TCET",
          code: "tcet",
          isActive: true,
          createdAt: "2026-01-01T00:00:00Z",
          studentCount: 5,
          staffCount: 2,
        },
      ],
    }),
  ],
  [
    "GET",
    "/dashboard/colleges/students",
    () => ({
      students: [
        {
          id: "s1",
          uid: "21CS1",
          username: "tcet_21cs1",
          email: null,
          phone: null,
          firstName: "Ravi",
          lastName: "K",
          isActive: true,
          createdAt: "2026-01-01T00:00:00Z",
          lastLoginAt: null,
        },
      ],
      pagination: pag(1),
    }),
  ],
  ["GET", /^\/portal\/assessment\/drafts/, () => ({ draft: null })],
];
http
  .createServer((rq, rs) => {
    const u = new URL(rq.url, "http://x");
    const p = u.pathname.replace(/^\/api/, "");
    const send = (s, b) => {
      rs.writeHead(s, { "content-type": "application/json" });
      rs.end(JSON.stringify(b));
    };
    rq.resume();
    if (u.pathname.startsWith("/health")) return send(200, { status: "OK" });
    const needs = !/auth\/jwt\/login|aptitude\/tests$/.test(p);
    if (needs && rq.headers.authorization !== "Bearer tok")
      return send(401, { success: false, message: "Unauthorized" });
    for (const [m, k, f] of R) {
      if (m !== rq.method) continue;
      const x = typeof k === "string" ? (k === p ? [p] : null) : p.match(k);
      if (x) return send(200, { success: true, data: f(x) });
    }
    if (rq.method !== "GET") return send(500, { success: false, message: "Database is down" });
    console.log("UNMOCKED", rq.method, p);
    send(404, { success: false, message: "Not mocked" });
  })
  .listen(4010, "127.0.0.1");
