import { expect, test } from "@playwright/test";

import { expectNoSeriousViolations } from "./support/axe";
import { signInWithEmailCode } from "./support/sign-in";

/**
 * NET-01-5 (Stretch): an organizer duplicates the seed event. The duplicate screen has no critical or
 * serious axe issues (blank dates, the filled form, and the error summary), the dates start blank,
 * and the copy is a draft with "(copy)" in its name, its own join code and nobody invited.
 *
 * Needs the local stack with supabase/seed.sql (fake data only). organizer01@example.com owns the
 * seed organization and event e0000000-...-000000000001 (10 - 11 Dec 2026, join code EXPO2026).
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const ORGANIZER = "organizer01@example.com";

test("duplicate the seed event into a new draft, axe-clean", async ({ page }, info) => {
  await signInWithEmailCode(page, ORGANIZER);

  await page.goto(`/organize/events/${EVENT}`);
  await page.getByRole("link", { name: "Duplicate event" }).click();
  await expect(page).toHaveURL(`/organize/events/${EVENT}/duplicate`);
  await expect(page.getByRole("heading", { level: 1, name: "Duplicate event" })).toBeVisible();
  await expectNoSeriousViolations(page, "duplicate event (blank)", info);

  // Dates start blank; submitting them blank shows the error summary.
  await expect(page.getByLabel("Start date")).toHaveValue("");
  await expect(page.getByLabel("End date")).toHaveValue("");
  await expect(page.getByLabel("Name of the new event")).toHaveValue("Sample Business Expo 2026 (copy)");
  await page.getByRole("button", { name: "Duplicate event" }).click();
  await expect(page.getByText("Start date is required.").first()).toBeVisible();
  await expectNoSeriousViolations(page, "duplicate event (errors)", info);

  // A unique name per run; the end date follows the start date (same 2-day length).
  const name = `Sample Expo Copy ${Date.now().toString(36)}${info.project.name.replace(/\W/g, "")}`;
  await page.getByLabel("Name of the new event").fill(name);
  await page.getByLabel("Start date").fill("2027-12-10");
  await expect(page.getByLabel("End date")).toHaveValue("2027-12-11");
  await expect(page.getByText("All 2 meeting windows move to the new dates.")).toBeVisible();
  await expectNoSeriousViolations(page, "duplicate event (filled)", info);
  await page.getByRole("button", { name: "Duplicate event" }).click();

  // The copy: a draft with a new join code and nobody invited.
  await expect(page).toHaveURL(/\/organize\/events\/[0-9a-f-]{36}\?duplicated=1/);
  await expect(page).not.toHaveURL(new RegExp(EVENT));
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByText("Event duplicated as a draft with a new join code.")).toBeVisible();
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("EXPO2026")).toHaveCount(0);

  await page.getByRole("link", { name: "Manage invites" }).click();
  await expect(page.getByText("No one is invited yet")).toBeVisible();
});
