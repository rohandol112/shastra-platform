import { expect, type Page, test as base } from "@playwright/test";
import { loadEnv } from "vite";
import { expectHealthyPage } from "../support";

const env = loadEnv("e2e", process.cwd(), "");
const API = "/backend/api";
const SIGN_IN_PATH = `${API}/portal/auth/jwt/login`;
const READ_METHODS = ["GET", "HEAD", "OPTIONS"];

const test = base.extend<{ blockedWrites: string[] }>({
  blockedWrites: [
    async ({ page }, use) => {
      const blocked: string[] = [];
      await page.route("**/backend/**", (route) => {
        const request = route.request();
        const { pathname } = new URL(request.url());
        if (READ_METHODS.includes(request.method()) || pathname === SIGN_IN_PATH) {
          return route.continue();
        }
        blocked.push(`${request.method()} ${pathname}`);
        return route.abort();
      });
      await use(blocked);
      expect(blocked, "live tests must never write").toEqual([]);
    },
    { auto: true },
  ],
});

async function read<T>(page: Page, path: string) {
  const token = await page.evaluate(() => localStorage.getItem("jwt_token"));
  const response = await page.request.get(`${API}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  expect(response.ok(), path).toBe(true);
  return (await response.json()).data as T;
}

test.describe("guest", () => {
  for (const path of ["/", "/contact", "/login", "/register"]) {
    test(`${path} renders`, async ({ page }) => expectHealthyPage(page, path));
  }

  for (const path of [
    "/problems",
    "/contests",
    "/dashboard",
    "/profile",
    "/admin",
    "/admin/users",
  ]) {
    test(`${path} requires sign-in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(`/login?redirect=${encodeURIComponent(path)}`);
    });
  }

  test("every public contest opens with its real title", async ({ page }) => {
    await page.goto("/contact");
    const { contests } = await read<{
      contests: Array<{ slug: string; title: string; status: string }>;
    }>(page, "/portal/contests?limit=50");
    expect(contests.length).toBeGreaterThan(0);
    for (const contest of contests.filter(({ status }) => status !== "RUNNING")) {
      await page.goto(`/contests/${contest.slug}`);
      await expect(page.getByText(contest.title).first()).toBeVisible();
    }
  });
});

const accounts = [
  {
    role: "student",
    login: "e2e.student@shastra.test",
    password: env.E2E_STUDENT_PASSWORD,
    pages: ["/dashboard", "/profile", "/problems", "/contests", "/aptitude"],
  },
  {
    role: "admin",
    login: "e2e.admin@shastra.test",
    password: env.E2E_ADMIN_PASSWORD,
    pages: [
      "/admin",
      "/admin/aptitude",
      "/admin/colleges",
      "/admin/contests",
      "/admin/contests/new",
      "/admin/plagiarism",
      "/admin/problems",
      "/admin/problems/new",
      "/admin/students",
      "/admin/submissions",
      "/admin/users",
    ],
  },
];

for (const { role, login, password, pages } of accounts) {
  test.describe(role, () => {
    test.skip(!password, `Set the ${role} password in .env.e2e.local`);

    test.beforeEach(async ({ page }) => {
      await page.goto("/login");
      await page.locator("form input").nth(0).fill(login);
      await page.locator("form input").nth(1).fill(password);
      await page.locator("form button[type=submit]").click();
      await expect(page).not.toHaveURL(/\/login/);
    });

    for (const path of pages) {
      test(`${path} loads real data`, async ({ page }) => expectHealthyPage(page, path));
    }

    test("a real problem opens in the workspace", async ({ page }) => {
      const { problems } = await read<{ problems: Array<{ slug: string; title: string }> }>(
        page,
        "/portal/problems?limit=1",
      );
      await page.goto(`/problems/${problems[0].slug}`);
      await expect(page.getByText(problems[0].title).first()).toBeVisible();
      await expect(page.locator(".cm-content")).toBeVisible();
    });
  });
}
