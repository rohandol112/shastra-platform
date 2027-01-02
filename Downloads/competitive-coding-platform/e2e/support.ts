import { expect, type Page } from "@playwright/test";

const BENIGN_ERRORS = /_vercel\/insights|Vercel Web Analytics|Failed to load resource/;

export function watchForProblems(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !BENIGN_ERRORS.test(message.text())) {
      problems.push(`console: ${message.text()}`);
    }
  });
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith("/backend") && response.status() >= 400) {
      problems.push(`${response.status()} ${response.request().method()} ${pathname}`);
    }
  });
  return problems;
}

export async function expectHealthyPage(page: Page, path: string) {
  const problems = watchForProblems(page);
  await page.goto(path);
  await expect(page.locator("h1, h2, h3").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  await expect(page.getByText("Page not found", { exact: false })).toHaveCount(0);
  expect(problems).toEqual([]);
}
