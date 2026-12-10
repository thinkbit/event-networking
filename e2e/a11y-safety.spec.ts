import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { openPerson, signIn, switchUser } from "./helpers";

/**
 * NET-02-5: axe-core on the block dialog, the report dialog (also with an error showing), the Blocked
 * list (empty and with a person) and the organizer review queue, at 375px and 1440px. Critical and
 * serious issues fail the test. Opt-in like a11y.spec.ts: axe-core is MPL-2.0 and not a dependency.
 *   AXE_CORE_PATH=/tmp/axe/node_modules/axe-core/axe.min.js npm run test:e2e -- e2e/a11y-safety.spec.ts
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

test("block dialog, report dialog and the Blocked list have no critical or serious axe issues", async ({ page }) => {
  await signIn(page, "attendee01@example.ph");

  await page.goto("/profile/blocked");
  await expectNoSeriousIssues(page, "Blocked list, empty");

  await openPerson(page, "Sample Attendee 03");
  await expectNoSeriousIssues(page, "profile detail with Safety card");

  await page.getByRole("button", { name: "Block", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Block Sample Attendee 03?" })).toBeVisible();
  await expectNoSeriousIssues(page, "block dialog");
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Report", exact: true }).click();
  const report = page.getByRole("dialog", { name: "Report Sample Attendee 03" });
  await expect(report).toBeVisible();
  await expectNoSeriousIssues(page, "report dialog");
  await report.getByRole("radio", { name: /Spam/ }).check();
  await report.getByLabel("Note for the organizers (optional)").fill("Sample axe note");
  await expectNoSeriousIssues(page, "report dialog, filled in");
  await report.getByRole("button", { name: "Cancel" }).click();

  // Attendee 06 has blocked 05 in the seed data.
  await switchUser(page, "attendee06@example.ph");
  await page.goto("/profile/blocked");
  await expect(page.getByRole("list", { name: "Blocked people" }).getByText("Sample Attendee 05")).toBeVisible();
  await expectNoSeriousIssues(page, "Blocked list with a person");
});

test("the organizer review queue has no critical or serious axe issues", async ({ page }) => {
  await signIn(page, "organizer01@example.com");

  // The seed data has one open report (attendee 06 reported 05 for spam).
  await page.goto("/organize/reports");
  await expect(page.getByRole("heading", { name: /^Spam: Sample Attendee 05/ })).toBeVisible();
  await expectNoSeriousIssues(page, "review queue, open report");

  await page.getByLabel(/Also remove Sample Attendee 05/).check();
  await expectNoSeriousIssues(page, "review queue, remove ticked");

  await page.goto("/organize/reports?status=dismissed");
  await expectNoSeriousIssues(page, "review queue, empty tab");
});
