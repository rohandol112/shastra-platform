import { defineConfig, devices } from "@playwright/test";
import { loadEnv } from "vite";

const env = loadEnv("e2e", process.cwd(), "");
const LIVE_BACKEND_URL =
  env.E2E_LIVE_BACKEND_URL || "http://nnixi70owzyzfiomblalf97w.195.35.7.46.sslip.io";
const MOCK_BACKEND_URL = "http://127.0.0.1:4010";
const desktop = { ...devices["Desktop Chrome"], channel: "chrome" };

const preview = (port: number, backendUrl: string) => ({
  command: `npx vite preview --host 127.0.0.1 --port ${port} --strictPort`,
  url: `http://127.0.0.1:${port}`,
  env: { BACKEND_URL: backendUrl },
});

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    {
      name: "mocked",
      testDir: "./e2e/mocked",
      use: { ...desktop, baseURL: "http://127.0.0.1:4012" },
    },
    { name: "live", testDir: "./e2e/live", use: { ...desktop, baseURL: "http://127.0.0.1:4013" } },
  ],
  webServer: [
    { command: "node e2e/mock-server.mjs", url: `${MOCK_BACKEND_URL}/health` },
    preview(4012, MOCK_BACKEND_URL),
    preview(4013, LIVE_BACKEND_URL),
  ],
});
