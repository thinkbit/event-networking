import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { expectNoSeriousViolations } from "./support/axe";
import { queryRows, runSql } from "./support/db";
import { signInWithEmailCode } from "./support/sign-in";

/**
 * NET-05-5: breaks inside a window, locations reserved for an attendee group, and the printable table
 * plan, at 375 px and 1440 px (the two Playwright projects).
 *  - axe finds no critical or serious issue on the break editor (also with an error), the
 *    reserved-location settings and the table plan;
 *  - a window saved with a 20:30-20:45 break has no slot in the break;
 *  - an organizer reserves a table for the Sponsor group and removes the reservation again;
 *  - the table plan lists slots, locations and meetings with no email address, and printed on A4
 *    (print media, 186 mm wide content) no column is cut off.
 *
 * Needs the local stack with supabase/seed.sql (fake data only, see README "Local development"), with
 * the seed dates moved into the future like e2e/availability.spec.ts. Every change is undone.
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const ORGANIZER_EMAIL = "organizer01@example.com";
/** An evening window on the last event day (the seed has none that late). */
const TEMP_WINDOW_START = "20:00";
const TEMP_WINDOW_LABEL = "20:00–21:00";
const RESERVE_LOCATION = "Table 4";
/** A4 portrait minus the 12 mm margins of the plan's @page rule: 186 mm at 96 dpi. */
const A4_CONTENT_PX = Math.floor((186 / 25.4) * 96);

const cleanup = () =>
  runSql(`
    delete from networking.meeting_windows
      where event_id = '${EVENT}' and (start_at at time zone 'Asia/Manila')::time = '${TEMP_WINDOW_START}:00';
    update networking.locations set reserved_group_id = null where event_id = '${EVENT}' and name = '${RESERVE_LOCATION}';
  `);

test.beforeAll(() => {
  if (process.env.E2E_SKIP_SEED_SHIFT !== "1") {
    runSql(readFileSync(join(__dirname, "support/shift-seed-dates.sql"), "utf8"));
  }
  cleanup();
});

test.afterAll(() => cleanup());

async function openSchedule(page: Page) {
  await page.context().clearCookies();
  await signInWithEmailCode(page, ORGANIZER_EMAIL);
  await page.goto(`/organize/schedule?event=${EVENT}`);
  await expect(page.getByRole("heading", { level: 1, name: "Slots & locations" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Edit window / }).first()).toBeVisible();
}

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("breaks: axe-clean editor, and no slots are generated during a break", async ({ page }, info) => {
  await openSchedule(page);
  await expect(page.getByText(/Break 10:30–10:45 \(no meetings\)/)).toBeVisible();

  await page.getByRole("button", { name: "Add window" }).click();
  const form = page.getByRole("form", { name: "New window" });
  await form.getByLabel("Day").selectOption({ index: (await form.getByLabel("Day").locator("option").count()) - 1 });
  await form.getByLabel("Start", { exact: true }).fill(TEMP_WINDOW_START);
  await form.getByLabel("End", { exact: true }).fill("21:00");
  await form.getByLabel("Slot length (minutes)").fill("15");

  // Add break: the focus moves to the new break's start; the suggestion is one slot mid-window.
  await form.getByRole("button", { name: "Add break" }).click();
  await expect(form.getByLabel("Break 1 start")).toBeFocused();
  await expect(form.getByLabel("Break 1 start")).toHaveValue("20:30");
  await expect(form.getByLabel("Break 1 end")).toHaveValue("20:45");
  await expect(form.getByText("3 slots: 20:00–20:15 … 20:45–21:00")).toBeVisible();
  await expectNoSeriousViolations(page, "break editor", info);

  // A break outside the window: the message names the break and is tied to its fields.
  await form.getByLabel("Break 1 end").fill("21:15");
  await expect(form.getByText(/A break must be inside the window's start and end times\. \(break 1\)/)).toBeVisible();
  await expect(form.getByLabel("Break 1 end")).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByRole("button", { name: "Add window" })).toBeDisabled();
  await expectNoSeriousViolations(page, "break editor with an error", info);

  // A second break, removed again: the focus goes back to Add break.
  await form.getByLabel("Break 1 end").fill("20:45");
  await form.getByRole("button", { name: "Add break" }).click();
  await expect(form.getByLabel("Break 2 start")).toBeFocused();
  await form.getByRole("button", { name: "Remove break 2" }).click();
  await expect(form.getByRole("button", { name: "Add break" })).toBeFocused();
  expect(await noSidewaysScroll(page)).toBe(true);

  await form.getByRole("button", { name: "Add window" }).click();
  await expect(form).toBeHidden();
  await expect(page.getByText(/Break 20:30–20:45 \(no meetings\)/)).toBeVisible();
  await expect(page.getByText("Window added: 3 slots and 1 break.")).toBeVisible();

  const slots = queryRows(`
    select to_char(s.starts_at at time zone 'Asia/Manila', 'HH24:MI')
    from networking.slots s join networking.meeting_windows w on w.id = s.window_id
    where w.event_id = '${EVENT}' and (w.start_at at time zone 'Asia/Manila')::time = '${TEMP_WINDOW_START}:00'
    order by s.starts_at`).map((r) => r[0]);
  expect(slots).toEqual(["20:00", "20:15", "20:45"]);

  // Clean up through the app.
  await page.getByRole("button", { name: `Delete window ${TEMP_WINDOW_LABEL}`, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: `Edit window ${TEMP_WINDOW_LABEL}`, exact: true })).toBeHidden();
});

test("reserved locations: axe-clean settings; reserve a table for sponsors and open it again", async ({ page }, info) => {
  await openSchedule(page);
  await expect(page.getByText("Reserved for Sponsor")).toBeVisible(); // Sponsor Booth A (seed)
  await expectNoSeriousViolations(page, "locations with a reserved booth", info);

  const reserve = page.getByRole("button", { name: `Reserve ${RESERVE_LOCATION} for a group`, exact: true });
  await reserve.click();
  const form = page.getByRole("form", { name: `Reserve ${RESERVE_LOCATION}` });
  const select = form.getByLabel(`${RESERVE_LOCATION} is reserved for`);
  await expect(select).toBeFocused();
  await expectNoSeriousViolations(page, "reserved-location form", info);
  await select.selectOption({ label: "Sponsor" });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  await expect(reserve).toBeFocused();
  await expect(page.getByText("Reserved for Sponsor")).toHaveCount(2);
  expect(
    queryRows(`select g.name from networking.locations l join networking.attendee_groups g on g.id = l.reserved_group_id
               where l.event_id = '${EVENT}' and l.name = '${RESERVE_LOCATION}'`),
  ).toEqual([["Sponsor"]]);

  // Escape closes the form without saving; then open the table to every meeting again.
  await reserve.click();
  await page.keyboard.press("Escape");
  await expect(reserve).toBeFocused();
  await reserve.click();
  await form.getByLabel(`${RESERVE_LOCATION} is reserved for`).selectOption({ label: "Any meeting (not reserved)" });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Reserved for Sponsor")).toHaveCount(1);
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("table plan: slots, locations and meetings without emails, axe-clean, and fits A4 when printed", async ({ page }, info) => {
  await openSchedule(page);
  await page.getByRole("link", { name: "Table plan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Table plan" })).toBeVisible();

  const table = page.getByRole("table", { name: /^Table plan for / });
  await expect(table).toBeVisible();
  await expect(table.getByRole("columnheader")).toHaveText(["Time", "Location", "Attendee", "Attendee"]);
  await expect(table.getByText("09:00–09:15")).toBeVisible();
  await expect(table.getByText("Sponsor Booth A").first()).toBeVisible();
  await expect(table.getByText(/Sample Attendee 0[12]/).first()).toBeVisible();
  expect(await page.locator("main").innerText()).not.toMatch(/@|example\.(ph|com)/);
  expect(await noSidewaysScroll(page)).toBe(true);
  await expectNoSeriousViolations(page, "table plan", info);

  await page.getByRole("link", { name: "Hide free tables" }).click();
  await expect(page.getByText("free tables hidden")).toBeVisible();
  await expect(table.getByText("Free", { exact: true })).toHaveCount(0);
  await expectNoSeriousViolations(page, "table plan, free tables hidden", info);
  await page.getByRole("link", { name: "Show free tables" }).click();

  // Print on A4: no app chrome, no controls, and every column inside the printable width.
  await page.setViewportSize({ width: A4_CONTENT_PX, height: 1100 });
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("header").first()).toBeHidden();
  await expect(page.getByRole("button", { name: "Print table plan" })).toBeHidden();
  const fit = await table.evaluate((el, width) => {
    const tableBox = el.getBoundingClientRect();
    const cells = [...el.querySelectorAll("th, td")].map((c) => c.getBoundingClientRect());
    const cellsOverflow = [...el.querySelectorAll("th, td")].filter((c) => c.scrollWidth > c.clientWidth + 1).length;
    return {
      tableRight: tableBox.right,
      tableLeft: tableBox.left,
      widest: Math.max(...cells.map((c) => c.right)),
      cellsOverflow,
      width,
    };
  }, A4_CONTENT_PX);
  expect(fit.tableLeft).toBeGreaterThanOrEqual(0);
  expect(fit.tableRight).toBeLessThanOrEqual(A4_CONTENT_PX + 1);
  expect(fit.widest).toBeLessThanOrEqual(fit.tableRight + 1);
  expect(fit.cellsOverflow).toBe(0);

  // And a real A4 PDF renders (Chromium only).
  if (info.project.name === "desktop-1440") {
    const pdf = await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true });
    expect(pdf.byteLength).toBeGreaterThan(1000);
  }
  await page.emulateMedia({ media: "screen" });
});
