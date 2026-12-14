import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end journeys (NET-E2E): the six journeys of JOURNEYS.md, one spec file each, run one after the other
 * (alphabetical file order, which the journeys are written for) against the local stack loaded with supabase/seed.sql (README, "Journey tests").
 *
 *   npm run db:reset && npm run test:journeys
 *
 * One browser project, because the journeys change the data (a journey that needs a phone sets its own
 * 375 px viewport). Run them on a freshly reset database.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  testMatch: [
    "organizer-setup.spec.ts",
    "join-and-match.spec.ts",
    "book-meeting.spec.ts",
    "chat-and-contacts.spec.ts",
    "safety.spec.ts",
    "organizer-results.spec.ts",
  ],
  globalSetup: "./e2e/support/journeys-global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  timeout: 120_000,
  expect: { timeout: 10_000 },
  use: { baseURL, trace: "off", screenshot: "only-on-failure", actionTimeout: 15_000 },
  projects: [{ name: "journeys", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npm run dev",
        url: baseURL,
        reuseExistingServer: true,
        timeout: 180_000,
        // The journeys sign in dozens of times from one address; the default of 10 sign-ins a minute
        // per address (NET-SEC) would refuse them. Only this test server gets the higher limit.
        env: { SIGN_IN_RATE_LIMIT_PER_MINUTE: "1000" },
      },
});
