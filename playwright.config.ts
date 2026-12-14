import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests (NET-02-3). They need the local stack from the README:
 *   npm run db:start   (Supabase with the demo seed, Mailpit on :54324)
 *   .env.local         (local Supabase URL + anon key, printed by `npm run db:status`)
 * Then `npm run test:e2e`. They are not part of `npm test` or CI (no database there).
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  // The six journeys change the data and need their own setup: they run with `npm run test:journeys` (NET-E2E).
  testIgnore: ["organizer-setup", "join-and-match", "book-meeting", "chat-and-contacts", "safety", "organizer-results"].map((name) => `**/${name}.spec.ts`),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "mobile-375", use: { ...devices["Pixel 7"], viewport: { width: 375, height: 800 } } }, { name: "desktop-1440", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "npm run dev", url: baseURL, reuseExistingServer: true, timeout: 120_000 },
});
