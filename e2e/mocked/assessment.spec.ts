import { expect, test } from "@playwright/test";

const DRAFT_DELAY_MS = 1200;
const user = { id: "u1", username: "asha", email: "asha@example.com", role: "USER" };

const problem = (id: string, title: string, type = "STANDARD") => ({
  id,
  title,
  slug: id,
  difficulty: "EASY",
  statement: `Statement of ${title}`,
  type,
  points: 10,
  bonusPoints: 0,
  orderIndex: 0,
  starterCode: null,
  sampleTestCases: [],
});

const section = (kind: string) => ({
  id: `section-${kind}`,
  kind,
  title: kind,
  orderIndex: 0,
  totalMarks: 10,
  questionCount: 0,
  problemCount: 1,
  status: "NOT_STARTED",
});

const sectionProblems: Record<string, ReturnType<typeof problem>[]> = {
  CODING: [problem("alpha", "Alpha"), problem("beta", "Beta")],
  AI_ASSISTED_CODE: [problem("gamma", "Gamma", "AI_ASSISTED")],
};

test("the assessment arena opens each section once and never mixes up drafts", async ({ page }) => {
  const started: string[] = [];
  const saved: { problemId: string; code: string }[] = [];

  await page.addInitScript((account) => {
    localStorage.setItem("jwt_token", "tok");
    localStorage.setItem(
      "shastra-auth",
      JSON.stringify({ state: { token: "tok", user: account }, version: 0 }),
    );
  }, user);

  await page.route(/\/portal\/contests\/[^/]+\/sections$/, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: { contest: {}, sections: [section("CODING"), section("AI_ASSISTED_CODE")] },
      },
    }),
  );
  await page.route(/\/sections\/[^/]+\/start$/, (route) => {
    const kind = route.request().url().split("/").at(-2) as string;
    started.push(kind);
    return route.fulfill({
      json: {
        success: true,
        data: {
          attemptId: `attempt-${kind}`,
          section: section(kind),
          status: "IN_PROGRESS",
          startedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          problems: sectionProblems[kind],
        },
      },
    });
  });
  await page.route(/\/portal\/ai\/session/, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          sessionId: "ai1",
          messages: [{ id: "m1", role: "assistant", content: "Earlier hint", createdAt: "" }],
          contextTokenLimit: 1000,
          contextTokensUsed: 10,
        },
      },
    }),
  );
  await page.route(/\/portal\/assessment\/drafts/, async (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      const body = request.postDataJSON();
      saved.push({ problemId: body.problemId, code: body.content.code });
      return route.fulfill({ json: { success: true, data: { draft: null } } });
    }
    const problemId = new URL(request.url()).searchParams.get("problemId");
    await new Promise((resolve) => setTimeout(resolve, DRAFT_DELAY_MS));
    return route.fulfill({
      json: {
        success: true,
        data: { draft: { content: { code: `saved-${problemId}`, language: "python" } } },
      },
    });
  });

  await page.goto("/contests/contest-1/arena");
  const editor = page.locator(".cm-content");
  await expect(editor).toHaveText("saved-alpha");

  await page.getByRole("button", { name: /Beta/ }).click();
  await page.getByRole("button", { name: /Alpha/ }).click();
  await page.getByRole("button", { name: /Beta/ }).click();
  await expect(editor).toHaveText("saved-beta");

  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("-typed");
  await expect.poll(() => saved.at(-1)).toEqual({ problemId: "beta", code: "saved-beta-typed" });

  await page.getByRole("button", { name: /AI-assisted coding/ }).click();
  await expect(editor).toHaveText("saved-gamma");
  await expect(page.getByTestId("ai-assistant-panel")).toBeVisible();
  await expect(page.getByText("Earlier hint")).toBeVisible();

  for (const { problemId, code } of saved) {
    expect(code.startsWith(`saved-${problemId}`), `${problemId}: ${code}`).toBe(true);
  }
  expect(started).toEqual(["CODING", "AI_ASSISTED_CODE"]);
});
