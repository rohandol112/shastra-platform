import { expect, test } from "@playwright/test";
import { expectHealthyPage } from "../support";

const user = {
  id: "u1",
  username: "asha",
  email: "asha@example.com",
  firstName: "Asha",
  role: "ADMIN",
};

const signedInPages = [
  "/contests/contest-1",
  "/contests/contest-2",
  "/contests/contest-1/arena",
  "/contests/contest-3/results",
  "/aptitude/a1",
  "/aptitude/a1/analysis",
  "/dashboard",
  "/profile",
  "/problems",
  "/problems/two-sum",
  "/contests",
  "/contests/contest-1/sections",
  "/contests/contest-1/sections/APTITUDE",
  "/aptitude",
  "/admin",
  "/admin/aptitude",
  "/admin/contests",
  "/admin/contests/new",
  "/admin/contests/k2/edit",
  "/admin/contests/k3/analysis",
  "/admin/plagiarism",
  "/admin/plagiarism/k3",
  "/admin/plagiarism/k3/r1",
  "/admin/problems",
  "/admin/problems/new",
  "/admin/problems/p1/edit",
  "/admin/students",
  "/admin/submissions",
  "/admin/submissions/sub1",
  "/admin/colleges",
  "/admin/users",
];

test.describe("guest pages", () => {
  for (const path of ["/", "/contact", "/login", "/register"]) {
    test(path, async ({ page }) => expectHealthyPage(page, path));
  }

  test("unknown address shows the not-found page", async ({ page }) => {
    await page.goto("/nope");
    await expect(page.getByText("404")).toBeVisible();
  });
});

test.describe("signed-in pages", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((account) => {
      localStorage.setItem("jwt_token", "tok");
      localStorage.setItem(
        "shastra-auth",
        JSON.stringify({ state: { token: "tok", user: account }, version: 0 }),
      );
    }, user);
  });

  for (const path of signedInPages) {
    test(path, async ({ page }) => expectHealthyPage(page, path));
  }

  test("a rejected delete shows the error and keeps the question", async ({ page }) => {
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/admin/aptitude");
    await page.getByRole("tab").nth(1).click();
    const panel = page.getByRole("tabpanel");
    await panel.getByText("Ratio").waitFor();
    await panel.getByRole("button").last().click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page.getByText("Database is down")).toBeVisible();
    await expect(panel.getByText("Ratio")).toBeVisible();
  });

  test("the code editor uses a monospace font", async ({ page }) => {
    await page.goto("/problems/two-sum");
    await expect(page.locator(".cm-content")).toHaveCSS("font-family", /JetBrains Mono/);
  });

  test("the FAQ link lands on the FAQ", async ({ page }) => {
    await page.goto("/contact");
    await page.getByRole("link", { name: /View FAQ/ }).click();
    await expect(page.locator("#faq")).toBeInViewport();
  });
});

test("guest signs in, returns to the requested page, then signs out", async ({ page }) => {
  await page.goto("/problems");
  await expect(page).toHaveURL(/\/login\?redirect=%2Fproblems/);
  await page.locator("form input").nth(0).fill("asha@example.com");
  await page.locator("form input").nth(1).fill("secret12");
  await page.locator("form button[type=submit]").click();
  await expect(page).toHaveURL(/\/problems$/);
  await page.locator("header button:visible, nav button:visible").last().click();
  await page
    .getByText(/log ?out|sign ?out/i)
    .first()
    .click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("jwt_token"))).toBeNull();
});
