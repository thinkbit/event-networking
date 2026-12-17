import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { expectNoSeriousViolations } from "./support/axe";
import { runSql } from "./support/db";
import { signInWithEmailCode } from "./support/sign-in";

/**
 * NET-05-4: the polish pass of Slots & locations, at 375 px and 1440 px (the two Playwright projects).
 *  - axe finds no critical or serious issue on the schedule editor (windows, the window form, also
 *    with an error), the locations list (also renaming and the delete dialog) and the availability
 *    day view with open, blocked and meeting slots;
 *  - at 375 px the day view is a vertical list of slots, and the page never scrolls sideways;
 *  - open, blocked and meeting slots differ by a word and an icon, not colour alone;
 *  - every window and location field has a visible label;
 *  - blocking and unblocking a slot works by keyboard, and the focus stays on the slot's button;
 *  - the window form and the rename form take the focus when they open and give it back when they
 *    close (Save, Cancel, Escape), and after a delete the focus does not fall to the top of the page.
 *
 * Needs the local stack with supabase/seed.sql (fake data only, see README "Local development"), with
 * the seed dates moved into the future like e2e/availability.spec.ts. Sample Attendee 01 has two
 * meetings on the first event day; organizer01 owns the sample event. Every change is undone at the
 * end of its test (the block, the extra window, the extra location, Deactivate).
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const ORGANIZER_EMAIL = "organizer01@example.com";
const ATTENDEE_EMAIL = "attendee01@example.ph";
const TEMP_LOCATION = "Sample Room NET-05-4";
/** A short evening window on the last event day (the seed has none that late). */
const TEMP_WINDOW_START = "20:00";
const TEMP_WINDOW_LABEL = "20:00–20:30";

test.beforeAll(() => {
  if (process.env.E2E_SKIP_SEED_SHIFT !== "1") {
    runSql(readFileSync(join(__dirname, "support/shift-seed-dates.sql"), "utf8"));
  }
  // Leftovers of an earlier run that stopped half-way.
  runSql(`
    delete from networking.availability_blocks b using networking.attendees a
      where a.id = b.attendee_id and a.email = '${ATTENDEE_EMAIL}' and a.event_id = '${EVENT}';
    delete from networking.locations where event_id = '${EVENT}' and name = '${TEMP_LOCATION}';
    delete from networking.meeting_windows
      where event_id = '${EVENT}' and (start_at at time zone 'Asia/Manila')::time = '${TEMP_WINDOW_START}:00';
  `);
});

async function signInAs(page: Page, email: string) {
  await page.context().clearCookies();
  await signInWithEmailCode(page, email);
}

/** axe reads half-faded colours of an opening dialog as a contrast problem: let animations finish first. */
async function settle(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Every visible control inside `scope` has a visible <label for> with text. */
async function expectVisibleLabels(scope: Locator) {
  const ids = await scope
    .locator("input:not([type=hidden]), select, textarea")
    .evaluateAll((els) => els.filter((el) => (el as HTMLElement).offsetParent !== null).map((el) => el.id));
  expect(ids.length).toBeGreaterThan(0);
  for (const id of ids) {
    expect(id, "every control has an id for its label").not.toBe("");
    const label = scope.page().locator(`label[for="${id}"]`);
    await expect(label, `visible label for #${id}`).toBeVisible();
    await expect(label).not.toHaveText(/^\s*$/);
  }
}

async function openSchedule(page: Page) {
  await page.goto(`/organize/schedule?event=${EVENT}`);
  await expect(page.getByRole("heading", { level: 1, name: "Slots & locations" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Edit window / }).first()).toBeVisible();
}

const dayView = (page: Page) => page.getByRole("list", { name: /^Your time slots on / });

test("axe: the schedule editor and the locations list have no critical or serious issues", async ({ page }, info) => {
  await signInAs(page, ORGANIZER_EMAIL);
  await openSchedule(page);
  expect(await noSidewaysScroll(page)).toBe(true);
  await expectNoSeriousViolations(page, "schedule editor", info);

  await page.locator("summary", { hasText: "Show slots" }).first().click();
  await expectNoSeriousViolations(page, "schedule editor, slots shown", info);

  await page.getByRole("button", { name: "Add window" }).click();
  const form = page.getByRole("form", { name: "New window" });
  await expect(form).toBeVisible();
  await expectNoSeriousViolations(page, "window form", info);
  await form.getByLabel("End", { exact: true }).fill("08:00");
  await expect(form.getByText("The window must end after it starts.")).toBeVisible();
  await expect(form.getByLabel("End", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expectNoSeriousViolations(page, "window form with an error", info);
  await form.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: /^Rename / }).first().click();
  await expect(page.getByRole("form", { name: /^Rename / })).toBeVisible();
  await expectNoSeriousViolations(page, "locations list, renaming", info);
  await page.getByRole("form", { name: /^Rename / }).getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: /^Delete / }).last().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await settle(page);
  await expectNoSeriousViolations(page, "locations list, delete dialog", info);
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("every window and location field has a visible label, and location buttons name their location", async ({ page }) => {
  await signInAs(page, ORGANIZER_EMAIL);
  await openSchedule(page);

  await page.getByRole("button", { name: "Add window" }).click();
  const form = page.getByRole("form", { name: "New window" });
  await expectVisibleLabels(form);
  for (const name of ["Day", "Start", "End", "Slot length (minutes)"]) {
    await expect(form.getByLabel(name, { exact: true })).toBeVisible();
  }
  await form.getByRole("button", { name: "Cancel" }).click();

  const locations = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Locations", exact: true }) });
  await expectVisibleLabels(page.locator("form").filter({ has: page.getByLabel("New location name") }));

  await page.getByRole("button", { name: /^Rename / }).first().click();
  await expectVisibleLabels(page.getByRole("form", { name: /^Rename / }));
  await page.keyboard.press("Escape");

  // Activate / Deactivate say which location they change (four "Deactivate" buttons told nothing apart).
  const toggles = await page.getByRole("button", { name: /^(Deactivate|Activate) / }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  expect(toggles.length).toBeGreaterThan(1);
  expect(new Set(toggles).size).toBe(toggles.length);
  // And each location's state is a word (with an icon), not only the lack of a badge.
  await expect(locations.getByText(/^(Active|Inactive)$/).first()).toBeVisible();
});

test("windows by keyboard: the form takes the focus and gives it back (add, edit, cancel, Escape, delete)", async ({ page }) => {
  await signInAs(page, ORGANIZER_EMAIL);
  await openSchedule(page);
  const addWindow = page.getByRole("button", { name: "Add window" });

  // Add window: the focus lands on Day; Escape closes the form and the focus is back on Add window.
  await addWindow.focus();
  await page.keyboard.press("Enter");
  const form = page.getByRole("form", { name: "New window" });
  await expect(form.getByLabel("Day")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(addWindow).toBeFocused();

  // Add an evening window, saved with Enter: the focus is back on Add window.
  await page.keyboard.press("Enter");
  await expect(form.getByLabel("Day")).toBeFocused();
  await form.getByLabel("Day").selectOption({ index: (await form.getByLabel("Day").locator("option").count()) - 1 });
  await form.getByLabel("Start", { exact: true }).fill(TEMP_WINDOW_START);
  await form.getByLabel("End", { exact: true }).fill("20:30");
  await form.getByLabel("Slot length (minutes)").fill("15");
  await form.getByLabel("Slot length (minutes)").press("Enter");
  await expect(form).toBeHidden();
  const edit = page.getByRole("button", { name: `Edit window ${TEMP_WINDOW_LABEL}`, exact: true });
  await expect(edit).toBeVisible();
  await expect(addWindow).toBeFocused();

  // Edit: the focus lands on Day of the edit form; Cancel gives it back to the same Edit button.
  await edit.focus();
  await page.keyboard.press("Enter");
  const editForm = page.getByRole("form", { name: "Edit window" });
  await expect(editForm.getByLabel("Day")).toBeFocused();
  await editForm.getByRole("button", { name: "Cancel" }).focus();
  await page.keyboard.press("Enter");
  await expect(editForm).toBeHidden();
  await expect(edit).toBeFocused();

  // Delete (the row disappears): the focus goes to Add window, not to the top of the page.
  const del = page.getByRole("button", { name: `Delete window ${TEMP_WINDOW_LABEL}`, exact: true });
  await del.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).focus();
  await page.keyboard.press("Enter");
  await expect(del).toBeHidden();
  await expect(addWindow).toBeFocused();
});

test("locations by keyboard: add, rename, deactivate and delete keep the focus on the page", async ({ page }) => {
  await signInAs(page, ORGANIZER_EMAIL);
  await openSchedule(page);
  const newName = page.getByLabel("New location name");

  // Add: the focus is back in the (now empty) name field, ready for the next location.
  await newName.fill(TEMP_LOCATION);
  await page.getByRole("button", { name: "Add location" }).focus();
  await page.keyboard.press("Enter");
  const rename = page.getByRole("button", { name: `Rename ${TEMP_LOCATION}`, exact: true });
  await expect(rename).toBeVisible();
  await expect(newName).toBeFocused();
  await expect(newName).toHaveValue("");

  // Rename: the focus lands on the name field; Escape gives it back to the Rename button.
  await rename.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("form", { name: `Rename ${TEMP_LOCATION}` }).getByRole("textbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(rename).toBeFocused();

  // Deactivate and Activate again by keyboard: the same button keeps the focus.
  await page.getByRole("button", { name: `Deactivate ${TEMP_LOCATION}`, exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: `Activate ${TEMP_LOCATION}`, exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: `Deactivate ${TEMP_LOCATION}`, exact: true })).toBeFocused();

  // Delete (the row disappears): the focus goes to the name field.
  await page.getByRole("button", { name: `Delete ${TEMP_LOCATION}`, exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).focus();
  await page.keyboard.press("Enter");
  await expect(rename).toBeHidden();
  await expect(newName).toBeFocused();
});

test("availability: a slot is blocked and made available by keyboard, with open, blocked and meeting slots passing axe", async ({ page }, info) => {
  await signInAs(page, ATTENDEE_EMAIL);
  await page.goto("/availability");
  const list = dayView(page);
  await expect(list).toBeVisible();
  await expect(list.locator('li[data-state="busy"]').first()).toBeVisible();

  // Reach the first Block button with Tab from the day heading.
  await page.locator("#availability-day-heading").click();
  let name = "";
  for (let i = 0; i < 40 && !name.startsWith("Block "); i++) {
    await page.keyboard.press("Tab");
    name = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
  }
  expect(name).toMatch(/^Block .+: I cannot meet then$/);
  const time = name.replace(/^Block /, "").replace(/: I cannot meet then$/, "");

  await page.keyboard.press("Enter");
  const makeAvailable = page.getByRole("button", { name: `Make available: ${time}`, exact: true });
  await expect(makeAvailable).toBeVisible();
  await expect(makeAvailable).toBeFocused();
  const row = list.locator("li", { has: makeAvailable });
  await expect(row).toHaveAttribute("data-state", "blocked");

  // Open, blocked and meeting slots are all on the page now.
  for (const state of ["open", "blocked", "busy"]) await expect(list.locator(`li[data-state="${state}"]`).first()).toBeVisible();
  await expectNoSeriousViolations(page, "availability day view with open, blocked and meeting slots", info);

  await page.keyboard.press("Enter");
  const block = page.getByRole("button", { name: `Block ${time}: I cannot meet then`, exact: true });
  await expect(block).toBeFocused();
  await expect(list.locator("li", { has: block })).toHaveAttribute("data-state", "open");
});

test("availability: open, blocked and meeting differ by word and icon; at 375 px the day is a vertical list", async ({ page }) => {
  await signInAs(page, ATTENDEE_EMAIL);
  await page.goto("/availability");
  const list = dayView(page);
  await expect(list).toBeVisible();

  const rows = list.locator(":scope > li");
  const count = await rows.count();
  expect(count).toBeGreaterThan(2);
  const words: Record<string, string> = { open: "Open", blocked: "Blocked", busy: "Meeting" };
  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);
    const state = (await row.getAttribute("data-state")) as string;
    await expect(row.getByText(words[state], { exact: true })).toBeVisible();
    await expect(row.locator("svg").first()).toBeVisible();
  }

  if (test.info().project.name === "mobile-375") {
    const boxes = await rows.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, bottom: r.bottom })));
    const listWidth = await list.evaluate((el) => el.getBoundingClientRect().width);
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i].x, "every slot starts at the same left edge").toBeCloseTo(boxes[0].x, 0);
      expect(boxes[i].y, "each slot is below the one before").toBeGreaterThanOrEqual(boxes[i - 1].bottom);
    }
    for (const box of boxes) expect(box.w, "each slot is as wide as the list").toBeCloseTo(listWidth, 0);
  }
  expect(await noSidewaysScroll(page)).toBe(true);
});
