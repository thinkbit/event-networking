import { expect, test } from "@playwright/test";

import { signIn } from "./helpers";

/**
 * NET-02-3: an invited attendee signs in, joins the seed event, completes their profile, finds
 * another attendee in the directory and opens their profile.
 *
 * Needs the local stack with supabase/seed.sql (fake data only). "Sample Attendee 11" is invited to
 * the seed event (join code EXPO2026) but has not joined; "Sample Attendee 02" is a joined,
 * visible attendee. The sign-in code arrives in Mailpit (local Supabase never sends real email).
 */
const JOIN_CODE = "EXPO2026";

// A valid 1x1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

test("join the seed event, complete a profile, find another attendee and open their profile", async ({ page }) => {
  await signIn(page);

  // Join with the invite link (joining again, on a re-run, changes nothing).
  await page.goto(`/join/${JOIN_CODE}`);
  await page.getByRole("button", { name: "Join this event" }).click();
  await expect(page).toHaveURL(/\/profile/);
  await expect(page.getByRole("heading", { name: "My profile", exact: true })).toBeVisible();

  // Complete the profile.
  await page.getByLabel("Display name").fill("Sample Attendee 11");
  await page.getByLabel("Job title").fill("Logistics Manager");
  await page.getByLabel("Company").fill("Sample Freight Co.");
  await page.getByLabel("Short bio").fill("Looking for payment partners. <script>alert(1)</script>");
  await page.getByRole("button", { name: /Save profile/i }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();

  // The script text is shown as plain text, never run.
  await page.reload();
  await expect(page.getByText("<script>alert(1)</script>", { exact: false }).first()).toBeVisible();

  // Upload a photo (checked by content on the server).
  await page.locator("#photo-file").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Upload photo" }).click();
  await expect(page.getByText("Photo updated.")).toBeVisible();
  await expect(page.getByAltText("Photo of Sample Attendee 11").first()).toBeVisible();

  // A file that is not an image is refused even with an image extension.
  await page.locator("#photo-file").setInputFiles({
    name: "fake.png",
    mimeType: "image/png",
    buffer: Buffer.from("<html><script>alert(1)</script></html>"),
  });
  await page.getByRole("button", { name: "Upload photo" }).click();
  await expect(page.getByText("Use a PNG, JPG or WebP image.")).toBeVisible();

  // Find another attendee in the directory and open their profile.
  await page.goto("/directory");
  await page.getByLabel("Search by name, company or title").locator("visible=true").fill("Sample Attendee 02");
  await page.getByRole("button", { name: "Search" }).click();
  const person = page.getByRole("link", { name: /Sample Attendee 02/ });
  await expect(person).toBeVisible();
  // Their email address is never on the page.
  await expect(page.getByText("attendee02@example.ph")).toHaveCount(0);
  await person.click();

  await expect(page).toHaveURL(/\/directory\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { name: "Sample Attendee 02", exact: true })).toBeVisible();
  await expect(page.getByText("Sample Payments Inc.").first()).toBeVisible();
  await expect(page.getByText("attendee02@example.ph")).toHaveCount(0);
});
