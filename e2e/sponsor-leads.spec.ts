import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

import { signInWithEmailCode } from "./support/sign-in";

/**
 * NET-08-5: sponsor lead reports. Needs the local stack with supabase/seed.sql right after
 * `npm run db:reset` (fake data only). Seed facts: Sample Attendee 05 (Sample Cloud Sponsor) scanned
 * Attendees 03 (note SHARED) and 04 (note private); Sample Attendee 10 scanned 06 without a note.
 * Organizers: 01 owner and 02 staff of "Sample Events PH", 03 owner of the other organization.
 * The test that changes data (sharing a note) puts it back, so the file can be re-run.
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const OTHER_EVENT = "e0000000-0000-4000-8000-000000000002";
const SPONSOR = "c0000000-0000-4000-8000-000000000005";
const SHARED_NOTE = "Interested in sample cloud credits; send the pricing sheet.";
const PRIVATE_NOTE = "Private sample reminder: ask about their budget.";

async function signInAs(page: Page, email: string) {
  await page.context().clearCookies();
  await signInWithEmailCode(page, email);
}

async function downloadText(page: Page, button: string | RegExp): Promise<{ name: string; text: string; bytes: Buffer }> {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: button }).click()]);
  const bytes = await readFile(await download.path());
  return { name: download.suggestedFilename(), text: bytes.toString("utf8").replace(/^﻿/, ""), bytes };
}

test("an owner opens the sponsor list and a report, and downloads the leads as CSV without emails", async ({ page }) => {
  await signInAs(page, "organizer01@example.com");

  await page.goto(`/organize/leads?event=${EVENT}`);
  await expect(page.getByRole("heading", { name: "Sponsor leads", exact: true })).toBeVisible();
  const list = page.getByRole("table", { name: /Sponsors and exhibitors of this event/ });
  await expect(list.getByRole("row")).toHaveCount(3); // header + 2 sponsors
  const row = list.getByRole("row", { name: /Sample Cloud Sponsor/ });
  await expect(row).toContainText("2"); // leads
  await expect(list.getByRole("rowheader", { name: /Sample Telco Sponsor/ })).toBeVisible();

  // Open the report from the list.
  await page.getByRole("link", { name: "Open report for Sample Cloud Sponsor" }).click();
  await expect(page).toHaveURL(new RegExp(`/organize/leads/${SPONSOR}`));
  await expect(page.getByRole("heading", { name: "Leads of Sample Cloud Sponsor" })).toBeVisible();
  const table = page.getByRole("table", { name: "Leads of Sample Cloud Sponsor" });
  await expect(table.getByRole("row")).toHaveCount(3); // header + 2 leads
  await expect(table.getByText("Sample Attendee 03")).toBeVisible();
  await expect(table.getByText("Sample Attendee 04")).toBeVisible();
  // The shared note is there; the private one is not, anywhere on the page.
  await expect(table.getByText(SHARED_NOTE)).toBeVisible();
  await expect(page.getByText(PRIVATE_NOTE)).toHaveCount(0);
  await expect(page.getByText("No note shared")).toHaveCount(1);
  // No email address on the page.
  expect(await page.locator("body").innerText()).not.toMatch(/@example\.(com|ph)/);

  // CSV: name, job title, company, how met, shared note.
  const file = await downloadText(page, /Download CSV of the leads of Sample Cloud Sponsor/);
  expect(file.name).toMatch(/^sample-business-expo-2026-leads-sample-cloud-sponsor-\d{4}-\d{2}-\d{2}\.csv$/);
  expect([...file.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const lines = file.text.split("\r\n").filter(Boolean);
  expect(lines[0]).toBe("Name,Job title,Company,How met,Shared note");
  expect(lines).toHaveLength(3);
  expect(lines.find((l) => l.startsWith("Sample Attendee 03"))).toContain(SHARED_NOTE);
  expect(lines.find((l) => l.startsWith("Sample Attendee 04"))).toMatch(/,Scanned,$/);
  expect(file.text).not.toMatch(/@|mail/i);
  expect(file.text).not.toContain("budget");
});

test("staff read a report but cannot download it; another organization sees nothing", async ({ page }) => {
  await signInAs(page, "organizer02@example.com"); // staff
  await page.goto(`/organize/leads/${SPONSOR}?event=${EVENT}`);
  await expect(page.getByRole("heading", { name: "Leads of Sample Cloud Sponsor" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Download CSV/ })).toHaveCount(0);
  await expect(page.getByText("Only organization owners and admins can download the CSV")).toBeVisible();
  const staffPost = await page.request.post("/organize/leads/export", { form: { event: EVENT, sponsor: SPONSOR } });
  expect(staffPost.status()).toBe(403);
  expect(await staffPost.text()).not.toContain("Sample Attendee 03");

  await signInAs(page, "organizer03@example.com"); // owner of the other organization
  const otherPost = await page.request.post("/organize/leads/export", { form: { event: EVENT, sponsor: SPONSOR } });
  expect(otherPost.status()).toBe(403);
  await page.goto(`/organize/leads?event=${EVENT}`);
  await expect(page.getByRole("heading", { name: /403/ })).toBeVisible();
  await page.goto(`/organize/leads/${SPONSOR}?event=${EVENT}`);
  await expect(page.getByRole("heading", { name: /403/ })).toBeVisible();
  await expect(page.getByText("Sample Attendee 03")).toHaveCount(0);

  // Their own event has no sponsors: a plain empty state.
  await page.goto(`/organize/leads?event=${OTHER_EVENT}`);
  await expect(page.getByRole("heading", { name: "No sponsors or exhibitors yet" })).toBeVisible();
});

test("a sponsor downloads their own leads and decides which note is shared; others get nothing", async ({ page }) => {
  await signInAs(page, "attendee05@example.ph"); // Sample Attendee 05, Sample Cloud Sponsor
  await page.goto("/leads");
  await expect(page.getByRole("heading", { name: "My leads", exact: true })).toBeVisible();
  const table = page.getByRole("table", { name: "My leads" });
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table.getByRole("rowheader", { name: "Sample Attendee 03" })).toBeVisible();
  // The sponsor sees their own private note, and that it is private.
  const row04 = table.getByRole("row", { name: /Sample Attendee 04/ });
  await expect(row04.getByText(PRIVATE_NOTE)).toHaveCount(1); // only in "Your note", not in "Shared note"
  await expect(table.getByText("Private: only you can read it", { exact: true })).toHaveCount(1);
  await expect(table.getByText("Shared with the organizers", { exact: true })).toHaveCount(1);

  // Share the private note, check the CSV, then put it back (also when a check fails, so the seed stays as it was).
  await page.getByRole("button", { name: "Share note about Sample Attendee 04" }).click();
  try {
    await expect(page.getByRole("status").filter({ hasText: "The note is now shared with the organizers." })).toBeFocused();
    await expect(table.getByText("Shared with the organizers", { exact: true })).toHaveCount(2);
    const own = await downloadText(page, "Download CSV of my leads");
    expect(own.name).toMatch(/^sample-business-expo-2026-leads-sample-cloud-sponsor-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(own.text).toContain(PRIVATE_NOTE);
    expect(own.text).not.toMatch(/@|mail/i);
  } finally {
    await page.getByRole("button", { name: "Stop sharing note about Sample Attendee 04" }).click();
  }
  await expect(page.getByRole("status").filter({ hasText: "The note is private again." })).toBeFocused();
  const again = await downloadText(page, "Download CSV of my leads");
  expect(again.text).not.toContain(PRIVATE_NOTE);
  expect(again.text).toContain(SHARED_NOTE);

  // Their own export only: a sponsor id in the form is ignored, and the other sponsor's leads never appear.
  const post = await page.request.post("/leads/export", {
    form: { event: EVENT, sponsor: "c0000000-0000-4000-8000-000000000010" },
  });
  expect(post.status()).toBe(200);
  const postText = await post.text();
  expect(postText).toContain("Sample Attendee 03");
  expect(postText).not.toContain("Sample Attendee 06");
  // A sponsor cannot open the organizers' pages or export route.
  const organizerPost = await page.request.post("/organize/leads/export", { form: { event: EVENT, sponsor: SPONSOR } });
  expect(organizerPost.status()).toBe(403);
});

test("an attendee who is not a sponsor has no lead list", async ({ page }) => {
  await signInAs(page, "attendee01@example.ph"); // a Buyer
  await page.goto("/leads");
  await expect(page.getByRole("heading", { name: "Lead lists are for sponsors and exhibitors" })).toBeVisible();
  await expect(page.getByText("Sample Attendee 03")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Download CSV/ })).toHaveCount(0);
  const mine = await page.request.post("/leads/export", { form: { event: EVENT } });
  expect(mine.status()).toBe(403);
  const theirs = await page.request.post("/organize/leads/export", { form: { event: EVENT, sponsor: SPONSOR } });
  expect(theirs.status()).toBe(403);
  expect(await theirs.text()).not.toContain("Sample Attendee 03");
  // The organizer pages are a 403 for an attendee without an org role.
  await page.goto(`/organize/leads/${SPONSOR}?event=${EVENT}`);
  await expect(page.getByRole("heading", { name: /403/ })).toBeVisible();
});
