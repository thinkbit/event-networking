import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openPerson, signIn, switchUser } from "./helpers";
import { expectNoSeriousViolations } from "./support/axe";

/**
 * NET-06-4: UX and accessibility of the meeting requests module, at 375 px (project "mobile-375")
 * and 1440 px (project "desktop-1440"):
 *  - axe (critical and serious fail) on the request dialog, the Inbox and Sent lists, the agenda and
 *    the cancel dialog, light and dark;
 *  - at 375 px the request dialog fits the screen and the times scroll inside it;
 *  - Accept and Decline show a loading state, and a double click sends one answer;
 *  - agenda times and tables are large ("9:15 AM · Table 4");
 *  - the request dialog works by keyboard and gives focus back to the page.
 *
 * Needs the local stack with supabase/seed.sql (fake data only, see docs/modules/NET-02.md):
 * "Sample Attendee 01" (buyer) may meet "Sample Attendee 04" (speaker), 01 has two meetings, and the
 * seed's second meeting window (11 Dec 2026, 1:00-3:00 PM Manila, six 20-minute times) is free for
 * both. Like e2e/meeting-requests.spec.ts it needs seed times that have not started yet: run
 * `npm run db:reset` while the 11 Dec window is still ahead. Every test cleans up after itself
 * (declined, or accepted and then cancelled), so all six times stay free. axe-core is MPL-2.0 and
 * not a dependency (see e2e/support/axe.ts).
 */
const BUYER_EMAIL = "attendee01@example.ph";
const SPEAKER_EMAIL = "attendee04@example.ph";
const BUYER = "Sample Attendee 01";
const SPEAKER = "Sample Attendee 04";

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  // Wait for open/close animations: axe would read half-faded colours as a contrast problem.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

async function useTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((value) => window.localStorage.setItem("nw-theme", value), theme);
}

/** Opens the speaker's profile and follows Request meeting: the request dialog. */
async function openRequestDialog(page: Page): Promise<Locator> {
  await openPerson(page, SPEAKER);
  await page.getByRole("link", { name: "Request meeting" }).click();
  await expect(page).toHaveURL(/\/requests\?to=/);
  const dialog = page.getByRole("dialog", { name: `Request a meeting with ${SPEAKER}` });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("radio").first(),
    "no free time left in the seed: run `npm run db:reset` before the seed's dates are over",
  ).toBeAttached();
  return dialog;
}

/** As the buyer, asks the speaker for the last free time. Returns the time label ("2:40–3:00 PM"). */
async function sendRequest(page: Page, marker: string): Promise<string> {
  const dialog = await openRequestDialog(page);
  const slot = dialog.locator('[data-slot="slot-picker-scroll"] label').last();
  const time = ((await slot.textContent()) ?? "").trim();
  await slot.click();
  await dialog.getByLabel("Message (optional)").fill(`Sample polish check ${marker}`);
  await dialog.getByRole("button", { name: `Send request to ${SPEAKER}` }).click();
  await expect(page).toHaveURL(/\/requests\?result=sent/);
  return time;
}

/** The speaker's pending request from the buyer, found by the run's marker. */
const receivedItem = (page: Page, marker: string) =>
  page.getByRole("list", { name: "Requests you received" }).getByRole("listitem").filter({ hasText: marker });

/**
 * Holds every server-action POST on /requests for a moment, so the loading state can be seen, and
 * counts them: a double click must post once.
 */
async function slowAndCountActions(page: Page): Promise<string[]> {
  const posts: string[] = [];
  await page.route(/\/requests/, async (route) => {
    const request = route.request();
    if (request.method() === "POST" && request.headers()["next-action"]) {
      posts.push(request.url());
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
    await route.continue();
  });
  return posts;
}

function marker(info: TestInfo) {
  return `polish-${info.project.name}-${Date.now()}`;
}

for (const theme of ["light", "dark"] as const) {
  test(`axe: request dialog, inbox and sent lists, agenda and cancel dialog (${theme})`, async ({ page }, info) => {
    await useTheme(page, theme);
    await signIn(page, BUYER_EMAIL);

    await openRequestDialog(page);
    await settle(page);
    await expectNoSeriousViolations(page, `request dialog (${theme})`, info);

    // Close it: the address goes back to /requests, which holds the Inbox and Sent lists.
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/requests$/);
    await expect(page.getByRole("list", { name: "Requests you received" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Requests you sent" })).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, `inbox and sent (${theme})`, info);

    await page.goto("/agenda");
    await expect(page.locator('[data-slot="agenda-headline"]').first()).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, `agenda (${theme})`, info);

    await page.getByRole("button", { name: /^Cancel the meeting with / }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, `cancel meeting dialog (${theme})`, info);
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(page.getByRole("dialog")).toBeHidden();
  });
}

test("at 375 px the request dialog fits the screen and the times scroll inside it", async ({ page }) => {
  test.skip(!isMobile(page), "phone layout only");
  // iPhone SE size: the smallest common phone screen.
  await page.setViewportSize({ width: 375, height: 667 });
  await signIn(page, BUYER_EMAIL);
  const dialog = await openRequestDialog(page);
  await settle(page);

  // The whole dialog is on screen, with a margin, and nothing scrolls sideways.
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  expect(box!.y + box!.height).toBeLessThanOrEqual(667);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  // Title, message and both buttons are visible without scrolling the dialog.
  const send = dialog.getByRole("button", { name: `Send request to ${SPEAKER}` });
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
  for (const target of [dialog.getByRole("heading", { name: `Request a meeting with ${SPEAKER}` }), dialog.getByLabel("Message (optional)"), send, cancel]) {
    await expect(target).toBeInViewport({ ratio: 1 });
  }
  for (const button of [send, cancel]) expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

  // The times are a scroll box of their own: they do not fit, so the box scrolls and the rest stays put.
  const times = dialog.locator('[data-slot="slot-picker-scroll"]');
  const size = await times.evaluate((el) => ({ overflow: getComputedStyle(el).overflowY, scroll: el.scrollHeight, client: el.clientHeight }));
  expect(size.overflow).toBe("auto");
  expect(size.scroll, "the seed's six free times are taller than the box at 375 × 667").toBeGreaterThan(size.client);
  const sendBefore = await send.boundingBox();
  await times.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  expect(await times.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await send.boundingBox()).toEqual(sendBefore);
  // The last time can be reached and picked; each time is a 44 px target.
  const last = dialog.locator('[data-slot="slot-picker-scroll"] label').last();
  await expect(last).toBeInViewport();
  expect((await last.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await last.click();
  await expect(dialog.getByText(/^Chosen time: /)).toBeVisible();
  await expect(send).toBeEnabled();
});

test("Accept shows a loading state and a double click sends one answer", async ({ page }, info) => {
  const run = marker(info);
  await signIn(page, BUYER_EMAIL);
  const time = await sendRequest(page, run);
  // The Sent list with a pending request (Cancel request on screen) passes axe.
  await expect(page.getByRole("list", { name: "Requests you sent" }).getByRole("listitem").filter({ hasText: run })).toHaveCount(1);
  await settle(page);
  await expectNoSeriousViolations(page, "sent list with a pending request", info);

  await switchUser(page, SPEAKER_EMAIL);
  await page.goto("/requests");
  const item = receivedItem(page, run);
  await expect(item).toHaveCount(1);
  // The Inbox with a pending request (Accept and Decline on screen) passes axe as well.
  await settle(page);
  await expectNoSeriousViolations(page, "inbox with a pending request", info);

  const posts = await slowAndCountActions(page);
  const accept = item.getByRole("button", { name: `Accept the request from ${BUYER}` });
  if (isMobile(page)) expect((await accept.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await accept.dblclick();

  // While it runs: spinner text, both buttons disabled.
  const accepting = item.getByRole("button", { name: `Accepting the request from ${BUYER}…` });
  await expect(accepting).toBeDisabled();
  await expect(accepting).toContainText("Accepting…");
  await expect(item.getByRole("button", { name: `Decline the request from ${BUYER}` })).toBeDisabled();

  await expect(page).toHaveURL(/\/requests\?result=accepted/);
  await expect(page.locator(":focus"), "focus moves to the result").toContainText("Accepted.");
  expect(posts, "one accept, however often the button was clicked").toHaveLength(1);
  const accepted = receivedItem(page, run);
  await expect(accepted.getByText("Accepted", { exact: true })).toBeVisible();
  await expect(accepted.getByText(/^Meeting at /)).toBeVisible();
  await expect(accepted.locator(".text-destructive")).toHaveCount(0);

  // Cleanup: cancel the meeting, so the time is free again for the next run.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.goto("/agenda");
  const meeting = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: BUYER }) }).filter({ hasText: time });
  await meeting.getByRole("button", { name: `Cancel the meeting with ${BUYER}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel meeting" }).click();
  await expect(page).toHaveURL(/\/agenda\?result=cancelled/);
});

test("Decline shows a loading state and a double click sends one answer", async ({ page }, info) => {
  const run = marker(info);
  await signIn(page, BUYER_EMAIL);
  await sendRequest(page, run);

  await switchUser(page, SPEAKER_EMAIL);
  await page.goto("/requests");
  const item = receivedItem(page, run);
  await expect(item).toHaveCount(1);

  const posts = await slowAndCountActions(page);
  await item.getByRole("button", { name: `Decline the request from ${BUYER}` }).dblclick();

  const declining = item.getByRole("button", { name: `Declining the request from ${BUYER}…` });
  await expect(declining).toBeDisabled();
  await expect(declining).toContainText("Declining…");
  await expect(item.getByRole("button", { name: `Accept the request from ${BUYER}` })).toBeDisabled();

  await expect(page).toHaveURL(/\/requests\?result=declined/);
  expect(posts, "one decline, however often the button was clicked").toHaveLength(1);
  await expect(receivedItem(page, run).getByText("Declined", { exact: true })).toBeVisible();
});

test("agenda times and tables are large enough to read at a glance", async ({ page }) => {
  await signIn(page, BUYER_EMAIL);
  await page.goto("/agenda");
  const headlines = page.locator('[data-slot="agenda-headline"]');
  await expect(headlines.first()).toBeVisible();

  for (const headline of await headlines.all()) {
    await expect(headline).toHaveText(/^\d{1,2}:\d{2} [AP]M · \S.*$/); // "9:00 AM · Table 1"
    const style = await headline.evaluate((el) => ({ size: parseFloat(getComputedStyle(el).fontSize), weight: Number(getComputedStyle(el).fontWeight) }));
    expect(style.size, "headline font size in px").toBeGreaterThanOrEqual(24);
    expect(style.weight).toBeGreaterThanOrEqual(600);
  }

  if (isMobile(page)) {
    const card = page.getByRole("listitem").filter({ has: headlines.first() });
    for (const button of await card.getByRole("button").or(card.getByRole("link", { name: /^Propose new time/ })).all()) {
      expect((await button.boundingBox())?.height ?? 0, "button height in px").toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("the request dialog works by keyboard and gives focus back to the page", async ({ page }) => {
  await signIn(page, BUYER_EMAIL);
  const dialog = await openRequestDialog(page);

  // Focus starts on the dialog itself (title and description are read first), not on a time.
  await expect(dialog).toBeFocused();
  await page.keyboard.press("Tab");
  const first = dialog.getByRole("radio").first();
  await expect(first).toBeFocused();
  await page.keyboard.press("Space");
  await expect(first).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(dialog.getByRole("radio").nth(1)).toBeChecked();
  await expect(dialog.getByText(/^Chosen time: /)).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(dialog.getByLabel("Message (optional)")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: `Send request to ${SPEAKER}` })).toBeFocused();

  // Escape closes without sending; focus goes to the page title.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/requests$/);
  await expect(page.getByRole("heading", { level: 1, name: "Meeting requests" })).toBeFocused();
});
