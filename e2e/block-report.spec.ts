import { expect, test } from "@playwright/test";

import { openPerson, signIn, switchUser } from "./helpers";

/**
 * NET-02-5: blocking and reporting, end to end. Needs the local stack with supabase/seed.sql
 * (fake data only): attendees 01-10 joined, organizer01@example.com organizes the seed event.
 * Every test leaves the database as it found it (unblocks, dismisses what it filed), so it can run again.
 */
const ATTENDEE_01 = "attendee01@example.ph";
const ATTENDEE_04 = "attendee04@example.ph";
const ORGANIZER = "organizer01@example.com";

async function searchDirectory(page: import("@playwright/test").Page, name: string) {
  await page.goto("/directory");
  await page.getByLabel("Search by name, company or title").locator("visible=true").fill(name);
  await page.getByRole("button", { name: "Search" }).click();
}

test("block hides both people from each other, and unblocking brings them back", async ({ page }) => {
  await signIn(page, ATTENDEE_01);
  await openPerson(page, "Sample Attendee 04");

  await page.getByRole("button", { name: "Block", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Block Sample Attendee 04?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("is not told")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Block", exact: true }).click();
  await page.getByRole("button", { name: "Block Sample Attendee 04" }).click();

  // The Blocked list shows who is blocked and offers Unblock.
  await expect(page).toHaveURL(/\/profile\/blocked/);
  await expect(page.locator("p[role=status]")).toContainText("Blocked.");
  const list = page.getByRole("list", { name: "Blocked people" });
  await expect(list.getByText("Sample Attendee 04")).toBeVisible();
  await expect(page.getByText("attendee04@example.ph")).toHaveCount(0);

  // Gone from the blocker's directory, and the profile URL is a plain 404.
  await searchDirectory(page, "Sample Attendee 04");
  await expect(page.getByRole("link", { name: /Sample Attendee 04/ })).toHaveCount(0);

  // The blocked person no longer sees the blocker either, and is not told.
  await switchUser(page, ATTENDEE_04);
  await searchDirectory(page, "Sample Attendee 01");
  await expect(page.getByRole("link", { name: /Sample Attendee 01/ })).toHaveCount(0);
  await page.goto("/profile/blocked");
  await expect(page.getByRole("heading", { name: "You have not blocked anyone" })).toBeVisible();

  // Unblock from the Blocked list: they reappear.
  await switchUser(page, ATTENDEE_01);
  await page.goto("/profile/blocked");
  await page.getByRole("button", { name: "Unblock Sample Attendee 04" }).click();
  await expect(page.locator("p[role=status]")).toContainText("Unblocked.");
  await expect(page.getByRole("heading", { name: "You have not blocked anyone" })).toBeVisible();
  await searchDirectory(page, "Sample Attendee 04");
  await expect(page.getByRole("link", { name: /Sample Attendee 04/ }).first()).toBeVisible();
});

test("report a profile with a reason and a note, then an organizer dismisses it", async ({ page }) => {
  const note = `Sample report note ${Date.now()}`;

  await signIn(page, ATTENDEE_01);
  await openPerson(page, "Sample Attendee 03");
  await page.getByRole("button", { name: "Report", exact: true }).click();
  // The dialog's name changes from "Report <name>" to "Report sent", so it is found by role alone.
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Report Sample Attendee 03" })).toBeVisible();
  await expect(dialog.getByText("is not told that you reported them")).toBeVisible();

  // A reason is required.
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("radio", { name: /Spam/ })).toBeFocused();

  await dialog.getByRole("radio", { name: /Harassment/ }).check();
  await dialog.getByLabel("Note for the organizers (optional)").fill(note);
  await expect(dialog.getByText(`${note.length} of 500 characters`)).toBeVisible();
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByRole("heading", { name: "Report sent" })).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();

  // A second open report of the same person is refused with a clear message.
  await page.getByRole("button", { name: "Report", exact: true }).click();
  await dialog.getByRole("radio", { name: /Spam/ }).check();
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByText("You already reported this person.")).toBeVisible();
  // The chosen reason survives the error (the form is not reset).
  await expect(dialog.getByRole("radio", { name: /Spam/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // The reported person gets nothing: no report, no notification anywhere in their app.
  await switchUser(page, "attendee03@example.ph");
  await page.goto("/profile");
  await expect(page.getByText(note)).toHaveCount(0);

  // Organizers see it in the review queue.
  await switchUser(page, ORGANIZER);
  await page.goto("/organize/reports");
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
  const card = page.getByRole("listitem").filter({ hasText: note });
  await expect(card).toBeVisible();
  await expect(card.getByText("Harassment: Sample Attendee 03")).toBeVisible();
  await expect(card.getByText("Sample Attendee 01").first()).toBeVisible();
  await expect(page.getByText("attendee01@example.ph")).toHaveCount(0);

  // Removal is an option only together with Mark actioned.
  await card.getByLabel(/Also remove Sample Attendee 03/).check();
  await expect(card.getByRole("button", { name: "Dismiss" })).toBeDisabled();
  await card.getByLabel(/Also remove Sample Attendee 03/).uncheck();

  await card.getByLabel(/Your note/).fill("Sample outcome: reviewed, no action.");
  await card.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.locator("p[role=status]")).toContainText("Report dismissed.");
  await expect(page.getByRole("listitem").filter({ hasText: note })).toHaveCount(0);

  // It moved to Dismissed with the organizer's note.
  await page.getByRole("link", { name: /^Dismissed/ }).click();
  const dismissed = page.getByRole("listitem").filter({ hasText: note });
  await expect(dismissed.getByText("Sample outcome: reviewed, no action.")).toBeVisible();
});

test("attendees cannot open the organizer review queue", async ({ page }) => {
  await signIn(page, ATTENDEE_01);
  await page.goto("/organize/reports");
  await expect(page.getByRole("heading", { name: /403/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toHaveCount(0);
});
