import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { signIn } from "./helpers";

/**
 * NET-02-4: axe-core on the join, profile, directory and profile detail pages (also with the
 * filter sheet open and with form errors showing) at 375px and 1440px. Critical and serious
 * issues fail the test.
 *
 * axe-core is MPL-2.0, which is outside this project's licence list (MIT / Apache-2.0 / BSD / ISC),
 * so it is NOT a dependency. Install it anywhere outside the repo and point to it:
 *   mkdir /tmp/axe && cd /tmp/axe && npm init -y && npm i axe-core
 *   AXE_CORE_PATH=/tmp/axe/node_modules/axe-core/axe.min.js npm run test:e2e -- e2e/a11y.spec.ts
 * Without AXE_CORE_PATH the tests are skipped.
 */
const axePath = process.env.AXE_CORE_PATH;
test.skip(!axePath, "set AXE_CORE_PATH to an axe.min.js (axe-core is MPL-2.0 and not a dependency)");

type AxeResult = { violations: { id: string; impact: string | null; help: string; nodes: { target: string[] }[] }[] };
declare global {
  interface Window {
    axe: { run: (context: Document, options: object) => Promise<AxeResult> };
  }
}

async function expectNoSeriousIssues(page: Page, label: string) {
  await page.waitForLoadState("networkidle");
  // Let dialog/sheet animations finish: axe would read half-faded colors as a contrast problem.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await page.evaluate(readFileSync(axePath as string, "utf8"));
  const result = await page.evaluate(() => window.axe.run(document, { resultTypes: ["violations"] }));
  const serious = result.violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join("; ")})`);
  expect(serious, `${label}: critical/serious axe issues`).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("join, profile, directory and profile detail have no critical or serious axe issues", async ({ page }) => {
  await page.goto("/join/EXPO2026");
  await expectNoSeriousIssues(page, "join");

  await page.goto("/profile");
  await expectNoSeriousIssues(page, "profile");

  await page.goto("/directory");
  await expectNoSeriousIssues(page, "directory");

  await page.goto("/directory?q=zzzzzz");
  await expectNoSeriousIssues(page, "directory, no results");

  await page.goto("/directory");
  await page.getByRole("link", { name: /Sample Attendee 02/ }).first().click();
  await expect(page.getByRole("heading", { name: "Sample Attendee 02", exact: true })).toBeVisible();
  await expectNoSeriousIssues(page, "profile detail");
});

test("states: filter sheet open, profile form errors, photo preview and error", async ({ page }) => {
  await page.goto("/directory");
  const filters = page.getByRole("button", { name: /^Filters/ });
  if (await filters.isVisible()) {
    await filters.click();
    await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
    await expectNoSeriousIssues(page, "directory, filter sheet open");
  }

  await page.goto("/profile");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Short bio").fill("x".repeat(501));
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.locator('[id$="-bio-error"]')).toBeVisible();
  await expectNoSeriousIssues(page, "profile, form errors");

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.locator("#photo-file").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png });
  await expect(page.getByAltText("Preview of me.png")).toBeVisible();
  await expectNoSeriousIssues(page, "profile, photo preview");

  await page.locator("#photo-file").setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await expect(page.locator("#photo-error")).toBeVisible();
  await expectNoSeriousIssues(page, "profile, photo error");
});
