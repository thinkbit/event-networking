import { expect, test, type Page } from "@playwright/test";

import { signIn } from "./helpers";
import { expectNoSeriousViolations } from "./support/axe";

/**
 * NET-07-5: accessibility of meeting feedback, at 375 px (project "mobile-375") and 1440 px (project
 * "desktop-1440"). axe (critical and serious fail) runs on the feedback form and the "did it
 * happen?" control on "My agenda", light and dark, in the empty state and with the inline error.
 *
 * Needs the local stack with supabase/seed.sql (fake data only): "Sample Attendee 01" has a meeting
 * with "Sample Attendee 05" (10 Dec 2026, 01:30 to 01:45 UTC) with no feedback yet. Feedback opens
 * only after the slot ends, so the spec skips itself before that time. It writes nothing: the
 * error state comes from the form's own check (no choice made), and the control is only read, so
 * the meeting status and contacts stay as seeded. The server rules are covered by
 * supabase/tests/meeting_feedback.test.sql. axe-core is MPL-2.0 and not a dependency (see
 * e2e/support/axe.ts).
 */
const EMAIL = "attendee01@example.ph";
const PARTNER = "Sample Attendee 05";
const SEED_MEETING_ENDS = Date.parse("2026-12-10T01:45:00Z");

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  // Wait for animations: axe would read half-faded colours as a contrast problem.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

for (const theme of ["light", "dark"] as const) {
  test(`axe: feedback form and meeting-happened control (${theme})`, async ({ page }, info) => {
    test.skip(Date.now() < SEED_MEETING_ENDS, "the seed meeting has not ended yet, so feedback is not open");
    await page.addInitScript((value) => window.localStorage.setItem("nw-theme", value), theme);
    await signIn(page, EMAIL);

    await page.goto("/agenda");
    await expect(page.getByRole("heading", { name: "Past meetings" })).toBeVisible();
    const meeting = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: PARTNER }) }).filter({ hasText: "With" });
    await expect(meeting).toHaveCount(1);

    const control = meeting.getByRole("group", { name: `Did this meeting with ${PARTNER} happen?` });
    await expect(control).toBeVisible();
    await expect(control.getByRole("button", { name: "Yes, it happened" })).toBeVisible();
    await expect(control.getByRole("button", { name: "No, it did not happen" })).toBeVisible();
    await expect(meeting.getByRole("group", { name: `Was your meeting with ${PARTNER} useful?` })).toBeVisible();
    await expect(meeting.getByLabel(`Note about your meeting with ${PARTNER}`)).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, `feedback form and control (${theme})`, info);

    // The form's own check: no choice made, so nothing is sent and the error is shown inline.
    await meeting.getByRole("button", { name: "Save feedback" }).click();
    await expect(meeting.getByRole("alert").filter({ hasText: "Choose Useful or Not useful." })).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, `feedback form with error (${theme})`, info);
  });
}
