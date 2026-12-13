import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

import { queryRows, runSql } from "./support/db";
import { signIn } from "./helpers";

/**
 * Journey 6 (JOURNEYS.md): the organizer reviews results and exports. Modules: NET-08, NET-06, NET-07
 * (step 4 needs the NET-08 Stretch, which is merged).
 *
 * Cast, mapped onto the seed event: Olivia = organizer01 (owner), Paolo = organizer02 (staff), the organizer of
 * another organization = organizer03, Gia = Sample Attendee 05 (Sample Cloud Sponsor, group Sponsor).
 * The figures are compared with what the database holds, so the journey also works after the other journeys
 * changed the data.
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const OLIVIA = "organizer01@example.com";
const PAOLO = "organizer02@example.com";
const OTHER_ORG = "organizer03@example.com";
const SHARED_NOTE = "Interested in sample cloud credits; send the pricing sheet.";
const PRIVATE_NOTE = "Private sample reminder: ask about their budget.";

const count = (sql: string) => Number(queryRows(sql)[0][0]);
const figure = (page: Page, label: string | RegExp) => page.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd[1]").first();

async function download(page: Page, button: string | RegExp) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: button }).click()]);
  const bytes = await readFile(await file.path());
  return { name: file.suggestedFilename(), text: bytes.toString("utf8").replace(/^﻿/, ""), bytes };
}

test.describe.configure({ mode: "serial" });

test.describe("Journey 6: organizer reviews results and exports", () => {
  test("1. the dashboard shows joined, completed profiles, requests, acceptance rate, booked and held, for all days and per day", async ({ page }) => {
    await signIn(page, OLIVIA);
    await page.goto(`/organize?event=${EVENT}`);
    await expect(page.getByRole("heading", { name: "Organizer dashboard", exact: true })).toBeVisible();
    for (const label of ["Attendees joined", "Profiles completed", "Requests sent", "Acceptance rate", "Meetings booked", "Meetings held"]) {
      await expect(figure(page, label), label).toBeVisible();
    }
    await expect(figure(page, "Requests sent")).toHaveText(String(count(`select count(*) from networking.meeting_requests where event_id = '${EVENT}'`)));
    await expect(figure(page, "Meetings booked")).toHaveText(String(count(`select count(*) from networking.meetings where event_id = '${EVENT}' and status <> 'cancelled'`)));
    await expect(figure(page, "Meetings held")).toHaveText(String(count(`select count(*) from networking.meetings where event_id = '${EVENT}' and status = 'held'`)));

    // Per day: the table has one row per event day and an "All days" row; the day filter narrows the figures.
    const perDay = page.getByRole("table", { name: /Dashboard figures by event day/ });
    await expect(perDay.getByRole("row")).toHaveCount(4); // header + 2 days + all days
    await expect(perDay.getByRole("row", { name: /All days/ })).toBeVisible();
    const day = (await page.getByRole("link", { name: /^\w{3}, Dec \d+, 2026$/ }).first().getAttribute("href")) ?? "";
    expect(day).toContain("day=");
    await page.goto(day);
    await expect(figure(page, "Requests sent")).toBeVisible();
  });

  test("2. filtering the meetings to day 1 and the Sponsor group, a no-show mark updates the counts", async ({ page }) => {
    await signIn(page, OLIVIA);
    await page.goto(`/organize?event=${EVENT}`);
    const noShowBefore = Number(await figure(page, /^No-show$/).innerText());
    const bookedBefore = count(`select count(*) from networking.meetings where event_id = '${EVENT}' and status = 'no_show'`);

    await page.getByRole("link", { name: "Meetings & exports" }).click();
    await expect(page).toHaveURL(/\/organize\/meetings/);
    await page.getByLabel("Day", { exact: true }).selectOption({ index: 1 }); // the event's first day
    await page.getByLabel("Attendee group").selectOption({ label: "Sponsor" });
    await page.getByRole("button", { name: "Apply filters" }).click();
    const table = page.getByRole("table", { name: /Meetings of this event/ });
    const rows = table.getByRole("row");
    await expect(rows).toHaveCount(2); // header + the sponsor meeting
    await expect(rows.nth(1)).toContainText("Sample Attendee 05");
    await rows.nth(1).getByRole("button", { name: /as no-show/i }).click();
    await expect(rows.nth(1)).toContainText(/No-show/);
    expect(count(`select count(*) from networking.meetings where event_id = '${EVENT}' and status = 'no_show'`)).toBe(bookedBefore + 1);

    await page.goto(`/organize?event=${EVENT}`);
    await expect(figure(page, /^No-show$/)).toHaveText(String(noShowBefore + 1));
  });

  test("3. she exports attendees, meetings and feedback as CSV: Manila times, no messages or notes, escaped cells, one audit row each", async ({ page }) => {
    // A cell that looks like a formula, to see it escaped.
    runSql(`update networking.attendees set company = '=HYPERLINK("http://example.com","click")' where id = 'c0000000-0000-4000-8000-000000000012'`);
    const auditBefore = count(`select count(*) from networking.audit_log where event_id = '${EVENT}' and action ilike '%export%'`);

    await signIn(page, OLIVIA);
    await page.goto(`/organize/meetings?event=${EVENT}`);
    const files: Record<string, string> = {};
    for (const kind of ["attendees", "meetings", "feedback"]) {
      const file = await download(page, new RegExp(`Download ${kind} CSV`, "i"));
      expect(file.name).toMatch(new RegExp(`^sample-business-expo-2026-${kind}-\\d{4}-\\d{2}-\\d{2}\\.csv$`));
      expect([...file.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      files[kind] = file.text;
    }

    // Times are in Asia/Manila.
    expect(files.meetings.split("\r\n")[0]).toContain("Start (Asia/Manila)");
    expect(files.meetings).toMatch(/\d{4}-\d{2}-\d{2} 09:00/);
    // No chat text, no contact notes, no badge codes, anywhere.
    const all = Object.values(files).join("\n");
    expect(all).not.toContain("See you at the table");
    expect(all).not.toContain("cold-chain");
    expect(all).not.toContain(PRIVATE_NOTE);
    expect(all).not.toContain("pricing sheet");
    expect(files.meetings.split("\r\n")[0]).not.toMatch(/message|note|badge/i);
    // A formula-like cell never starts a cell.
    const line = files.attendees.split("\r\n").find((l) => l.includes("HYPERLINK"));
    expect(line, "the formula-like company is in the attendees CSV").toBeTruthy();
    expect(line).not.toMatch(/(^|,)"?=/);
    // One audit_log row per export.
    expect(count(`select count(*) from networking.audit_log where event_id = '${EVENT}' and action ilike '%export%'`) - auditBefore).toBe(3);
    runSql(`update networking.attendees set company = 'Sample Software House' where id = 'c0000000-0000-4000-8000-000000000012'`);
  });

  test("4. Gia's sponsor lead report lists the people she scanned with only the notes she shared, as a CSV without emails (NET-08-5 Stretch)", async ({ page }) => {
    await signIn(page, OLIVIA);
    await page.goto(`/organize/leads?event=${EVENT}`);
    await page.getByRole("link", { name: "Open report for Sample Cloud Sponsor" }).click();
    await expect(page.getByRole("heading", { name: "Leads of Sample Cloud Sponsor" })).toBeVisible();
    const table = page.getByRole("table", { name: "Leads of Sample Cloud Sponsor" });
    await expect(table.getByText("Sample Attendee 03")).toBeVisible();
    await expect(table.getByText(SHARED_NOTE)).toBeVisible();
    await expect(page.getByText(PRIVATE_NOTE)).toHaveCount(0);
    expect(await page.locator("body").innerText()).not.toMatch(/@example\.(com|ph)/);

    const file = await download(page, /Download CSV of the leads of Sample Cloud Sponsor/);
    expect(file.name).toMatch(/-leads-sample-cloud-sponsor-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(file.text).toContain(SHARED_NOTE);
    expect(file.text).not.toMatch(/@|mail/i);
    expect(file.text).not.toContain("budget");
  });

  test("5. Paolo (staff) cannot export: no buttons, and a direct call returns 403", async ({ page }) => {
    await signIn(page, PAOLO);
    await page.goto(`/organize/meetings?event=${EVENT}`);
    await expect(page.getByRole("table", { name: /Meetings of this event/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Download .* CSV/ })).toHaveCount(0);
    for (const kind of ["attendees", "meetings", "feedback"]) {
      const response = await page.request.post(`/organize/meetings/export/${kind}`, { form: { event: EVENT } });
      expect(response.status(), kind).toBe(403);
      expect(await response.text()).not.toContain("example.ph");
    }
  });

  test("6. an organizer of another organization opening this event's dashboard gets not-found", async ({ page }) => {
    // Known bug thinkbit/event-networking#93: the app answers with its 403 page ("Access denied"), not a not-found, so
    // the event's existence is confirmed to another organization. Reported as passed while it fails; fails once fixed.
    test.fail(true, "Open bug thinkbit/event-networking#93: another organization's organizer gets 403 instead of not-found");
    await signIn(page, OTHER_ORG);
    await page.goto(`/organize?event=${EVENT}`);
    await expect(page.getByText("Sample Business Expo 2026")).toHaveCount(0); // never any of the event's data
    await expect(page.getByRole("heading", { name: /404|not found/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /403|access denied/i })).toHaveCount(0);
  });
});
