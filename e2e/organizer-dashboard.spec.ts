import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { signInWithEmailCode } from "./support/sign-in";

/**
 * NET-08-3: the main organizer flow. A seed organizer (Sample Organizer 01, owner of "Sample Events
 * PH") opens the dashboard, opens the meetings table, filters it and downloads the meetings CSV.
 * An organizer of the other organization cannot download this event's CSV.
 *
 * Needs the local stack with supabase/seed.sql right after `npm run db:reset` (fake data only):
 *   event "Sample Business Expo 2026": 10 attendees joined, 5 requests (2 accepted), 2 scheduled meetings
 *   on Dec 10 (09:00 and 09:30, Asia/Manila): Sample Attendee 01 + 02 and Sample Attendee 05 + 01.
 * It does not change any data, so it can be re-run. The sign-in codes arrive in Mailpit.
 */
const OWNER = "organizer01@example.com";
const OTHER_ORG_OWNER = "organizer03@example.com";
const EVENT_ID = "e0000000-0000-4000-8000-000000000001";

test("owner opens the dashboard and the meetings table, then downloads the meetings CSV", async ({ page }) => {
  await signInWithEmailCode(page, OWNER);

  // Dashboard: the figures of the seed event. (Attendees joined can be 11 after the NET-02 test joined one more.)
  await page.goto(`/organize?event=${EVENT_ID}`);
  await expect(page.getByRole("heading", { name: "Organizer dashboard", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sample Business Expo 2026" })).toBeVisible();
  const figure = (label: string) => page.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd[1]");
  await expect(figure("Requests sent")).toHaveText("5");
  await expect(figure("Acceptance rate")).toHaveText("40.0%");
  await expect(figure("Meetings booked")).toHaveText("2");
  await expect(figure("Meetings held")).toHaveText("0");

  // Meetings table, reached from the dashboard.
  await page.getByRole("link", { name: /Meetings & exports/ }).click();
  await expect(page).toHaveURL(/\/organize\/meetings/);
  await expect(page.getByRole("heading", { name: "Meetings", exact: true })).toBeVisible();
  const table = page.getByRole("table", { name: /Meetings of this event/ });
  // The table scrolls inside its own box; the page itself never scrolls sideways (375px and 1440px).
  await expect(table).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expect(table.getByRole("row")).toHaveCount(3); // header + 2 meetings
  await expect(table.getByText("Sample Attendee 02")).toBeVisible();
  await expect(table.getByText("09:00")).toBeVisible();
  // Times are in the event time zone, and the page says which.
  await expect(page.getByText("Times are shown in Asia/Manila")).toBeVisible();

  // Filter by attendee group: only the Buyer/Seller meeting.
  await page.getByLabel("Attendee group").selectOption({ label: "Seller" });
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/group=/);
  await expect(table.getByRole("row")).toHaveCount(2); // header + 1 meeting
  await expect(table.getByText("Sample Attendee 02")).toBeVisible();
  // ... and a filter without results shows the empty state with a way back.
  await page.getByLabel("Status").selectOption({ label: "Held" });
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("heading", { name: "No meetings match these filters" })).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).first().click();
  await expect(table.getByRole("row")).toHaveCount(3);

  // Download the meetings CSV (owners and admins only).
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download meetings CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^sample-business-expo-2026-meetings-\d{4}-\d{2}-\d{2}\.csv$/);
  const path = await download.path();
  const bytes = await readFile(path);
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 byte order mark, for Excel
  const lines = bytes.toString("utf8").replace(/^﻿/, "").split("\r\n");
  const header = lines[0].split(",");
  expect(header).toContain("Start (Asia/Manila)");
  expect(header).toContain("Time zone");
  expect(lines[0]).not.toMatch(/message|note|badge/i);
  const rows = lines.slice(1).filter(Boolean);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toContain("2026-12-10 09:00");
  expect(rows[0]).toContain("Asia/Manila");
  expect(rows[0]).toContain("Sample Attendee 01");
  expect(rows[0]).toContain("attendee02@example.ph");
  // Only this event: no row of the other organization's event, no private chat or contact text.
  expect(bytes.toString("utf8")).not.toMatch(/Sample Tech Summit/);
});

test("an organizer of another organization cannot download this event's CSV", async ({ page }) => {
  await signInWithEmailCode(page, OTHER_ORG_OWNER);
  const response = await page.request.post("/organize/meetings/export/meetings", { form: { event: EVENT_ID } });
  expect(response.status()).toBe(403);
  expect(await response.text()).not.toContain("attendee01@example.ph");
  // They cannot open this event's meetings page either: the 403 page, and none of its data.
  await page.goto(`/organize/meetings?event=${EVENT_ID}`);
  await expect(page.getByRole("heading", { name: /403/ })).toBeVisible();
  await expect(page.getByText("Sample Attendee 02")).toHaveCount(0);
});
