import { expect, test, type Page } from "@playwright/test";

import { signIn } from "./helpers";
import { expectNoSeriousViolations } from "./support/axe";

/**
 * NET-07-4: UX and accessibility of messaging and contacts, at 375 px (project "mobile-375") and
 * 1440 px (project "desktop-1440"):
 *  - axe (critical and serious fail) on Messages, a conversation, My contacts (with the note editor
 *    open), My badge and Add contact (with an error), light and dark;
 *  - at 375 px the message box and Send stay on screen when the on-screen keyboard opens;
 *  - the badge QR is at least 300 CSS px wide (about 5 cm on a phone) with the badge code in text
 *    right below it;
 *  - a new message is announced to screen readers and focus stays where it was;
 *  - the private note editor works by keyboard and gives focus back.
 *
 * Needs the local stack with supabase/seed.sql (fake data only): "Sample Attendee 01" and "Sample
 * Attendee 02" have an accepted meeting, so their chat is open, and 01 saved 02 as a contact with a
 * note. Messages sent here stay in that thread (each run uses its own marker); the note is saved
 * unchanged. axe-core is MPL-2.0 and not a dependency (see e2e/support/axe.ts).
 */
const BUYER_EMAIL = "attendee01@example.ph";
const PARTNER_EMAIL = "attendee02@example.ph";
const BUYER = "Sample Attendee 01";
const PARTNER = "Sample Attendee 02";

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  // Wait for animations: axe would read half-faded colours as a contrast problem.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

async function useTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((value) => window.localStorage.setItem("nw-theme", value), theme);
}

/** The thread in the Messages list, by the other person's name (then an unread count and "closed" when they apply). */
const threadLink = (page: Page, name: string) =>
  page.getByRole("link", { name: new RegExp(`^${name}(, \\d+ unread messages?)?(, closed)?, open conversation$`) });

async function openThread(page: Page, name: string) {
  await page.goto("/messages");
  await threadLink(page, name).click();
  await expect(page.getByRole("log", { name: `Conversation with ${name}` })).toBeVisible();
}

for (const theme of ["light", "dark"] as const) {
  test(`axe: messages, conversation, My contacts, note editor, My badge and Add contact (${theme})`, async ({ page }, info) => {
    await useTheme(page, theme);
    await signIn(page, BUYER_EMAIL);

    await page.goto("/messages");
    await expect(threadLink(page, PARTNER)).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, `messages (${theme})`, info);

    await threadLink(page, PARTNER).click();
    await expect(page.getByRole("log", { name: `Conversation with ${PARTNER}` })).toBeVisible();
    await expect(page.getByLabel(`Message to ${PARTNER}`)).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, `conversation (${theme})`, info);

    await page.goto("/contacts");
    await expect(page.getByRole("heading", { name: PARTNER, level: 2 })).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, `My contacts (${theme})`, info);

    await page.getByRole("button", { name: `Edit note for ${PARTNER}` }).click();
    await expect(page.getByLabel(`Private note about ${PARTNER}`)).toBeFocused();
    await settle(page);
    await expectNoSeriousViolations(page, `note editor (${theme})`, info);

    await page.goto("/contacts/badge");
    await expect(page.getByRole("img", { name: new RegExp(`^Badge QR code of ${BUYER}`) })).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, `My badge (${theme})`, info);

    await page.goto("/contacts/add");
    await page.getByLabel("Badge code or link").fill("not a badge code");
    await page.getByRole("button", { name: "Save contact" }).click();
    await expect(page.locator("#badge-code-error")).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, `Add contact with an error (${theme})`, info);
  });
}

test("at 375 px the message box and Send stay on screen when the keyboard opens", async ({ page }) => {
  test.skip(!isMobile(page), "phone layout only");
  // iPhone SE size: the smallest common phone screen.
  await page.setViewportSize({ width: 375, height: 667 });
  await signIn(page, BUYER_EMAIL);
  await openThread(page, PARTNER);

  const box = page.getByLabel(`Message to ${PARTNER}`);
  const send = page.getByRole("button", { name: "Send", exact: true });
  const header = page.getByRole("banner");
  const log = page.getByRole("log", { name: `Conversation with ${PARTNER}` });

  /** Fully on screen and not under the sticky app header. */
  async function expectOnScreen() {
    const top = await header.evaluate((el) => el.getBoundingClientRect().bottom);
    for (const target of [box, send]) {
      await expect(target).toBeInViewport({ ratio: 1 });
      expect(await target.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(top);
    }
  }

  // Without scrolling, as soon as the conversation opens.
  await expectOnScreen();

  // Phones are asked to shrink the page when the keyboard opens (Chrome on Android); other browsers
  // only shrink the visible part, and the message box follows it (see keyboardInset()).
  expect(await page.locator('meta[name="viewport"]').getAttribute("content")).toContain("interactive-widget=resizes-content");

  // The keyboard opens: it takes about 300 px of a 667 px screen and the page shrinks to the rest.
  // The page scrolls so the messages end just above the box, which is not stuck over them.
  await box.focus();
  await page.setViewportSize({ width: 375, height: 367 });
  await expectOnScreen();
  const logBottom0 = await log.evaluate((el) => el.getBoundingClientRect().bottom);
  const boxTop0 = await box.evaluate((el) => el.getBoundingClientRect().top);
  expect(logBottom0, "the box does not cover the messages").toBeLessThanOrEqual(boxTop0);

  // A long draft grows the box only up to its limit: Send stays on screen, and so do recent messages.
  await box.fill(Array.from({ length: 12 }, (_, i) => `Sample line ${i + 1}`).join("\n"));
  await expectOnScreen();
  await expect(box).toBeFocused();
  const logBottom = await log.evaluate((el) => el.getBoundingClientRect().bottom);
  const headerBottom = await header.evaluate((el) => el.getBoundingClientRect().bottom);
  const boxTop = await box.evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.min(logBottom, boxTop) - headerBottom, "some of the conversation is visible above the box").toBeGreaterThan(40);
  await box.fill("");
});

test("the badge QR is large enough to scan from about 50 cm, with the badge code in text below it", async ({ page }) => {
  await signIn(page, BUYER_EMAIL);
  await page.goto("/contacts/badge");

  const qr = page.getByRole("img", { name: new RegExp(`^Badge QR code of ${BUYER}`) });
  await expect(qr).toBeVisible();
  const box = (await qr.boundingBox())!;
  // 300 CSS px is about 5 cm on a phone screen: the usual rule is a code 1/10 of the scanning distance.
  expect(box.width).toBeGreaterThanOrEqual(300);
  expect(Math.abs(box.height - box.width)).toBeLessThanOrEqual(1);
  const modules = Number((await qr.getAttribute("viewBox"))?.split(" ")[2]);
  expect(box.width / modules, "each module (dot) is at least 6 CSS px").toBeGreaterThanOrEqual(6);
  await expect(qr).toBeInViewport({ ratio: 1 });

  // The code is printed right under the QR, large and in groups of four, inside the same figure.
  const figure = page.getByRole("figure", { name: /Badge code/ });
  await expect(figure).toBeVisible();
  const code = figure.locator('[data-slot="badge-code"]');
  await expect(code).toHaveText(/^[0-9a-f]{4}( [0-9a-f]{4}){7}$/);
  const codeBox = (await code.boundingBox())!;
  expect(codeBox.y).toBeGreaterThanOrEqual(box.y + box.height);
  expect(codeBox.y - (box.y + box.height), "directly below the QR").toBeLessThan(80);
  expect(parseFloat(await code.evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(18);

  // Typed as shown (with the spaces), it is accepted on Add contact; saving yourself is refused.
  const typed = (await code.textContent()) ?? "";
  await page.goto("/contacts/add");
  await page.getByLabel("Badge code or link").fill(typed);
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(page.locator("#badge-code-error")).toHaveText(/not your own badge/);
});

test("a new message is announced to screen readers without moving focus", async ({ page, browser }, info) => {
  const marker = `polish-${info.project.name}-${Date.now()}`;
  await signIn(page, BUYER_EMAIL);
  await openThread(page, PARTNER);

  const box = page.getByLabel(`Message to ${PARTNER}`);
  const log = page.getByRole("log", { name: `Conversation with ${PARTNER}` });
  // One polite live region announces new messages; the log itself stays quiet so nothing is read twice.
  const announcer = page.locator('[data-slot="thread-announcer"]');
  await expect(announcer).toHaveAttribute("role", "status");
  await expect(announcer).toHaveText("");
  await expect(log).toHaveAttribute("aria-live", "off");

  await box.fill(`Sample draft ${marker}`);
  await expect(box).toBeFocused();

  // The partner replies from their own browser.
  const other = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: page.viewportSize() });
  try {
    const otherPage = await other.newPage();
    await signIn(otherPage, PARTNER_EMAIL);
    await openThread(otherPage, BUYER);
    await otherPage.getByLabel(`Message to ${BUYER}`).fill(`Sample reply ${marker}`);
    await otherPage.getByRole("button", { name: "Send", exact: true }).click();
    await expect(otherPage.getByLabel(`Message to ${BUYER}`)).toHaveValue("");
  } finally {
    await other.close();
  }

  // Within a poll (3 s) the reply is in the log and announced; focus and the draft are untouched.
  await expect(log.getByText(`Sample reply ${marker}`)).toBeVisible();
  await expect(announcer).toHaveText(`${PARTNER}: Sample reply ${marker}`);
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(`Sample draft ${marker}`);

  // Sending by keyboard keeps focus in the box and confirms it.
  await box.press("Control+Enter");
  await expect(box).toHaveValue("");
  await expect(announcer).toHaveText("Message sent.");
  await expect(box).toBeFocused();
  await expect(log.getByText(`Sample draft ${marker}`)).toBeVisible();

  // Sending with the button also brings focus back to the box.
  await box.fill(`Sample second ${marker}`);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
});

test("the private note editor works by keyboard and gives focus back", async ({ page }) => {
  await signIn(page, BUYER_EMAIL);
  await page.goto("/contacts");

  const edit = page.getByRole("button", { name: `Edit note for ${PARTNER}` });
  const note = page.getByLabel(`Private note about ${PARTNER}`);
  await edit.focus();
  await page.keyboard.press("Enter");
  await expect(note).toBeFocused();
  const original = await note.inputValue();

  // Cancel (Tab, Tab, Enter) closes the editor and puts focus back on the button.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(note).toBeHidden();
  await expect(edit).toBeFocused();

  // Save (unchanged) with the keyboard: focus comes back and a screen reader hears it was saved.
  await page.keyboard.press("Enter");
  await expect(note).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Save note" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(note).toBeHidden();
  await expect(edit).toBeFocused();
  await expect(page.locator(`[data-slot="note-status"]`).first()).toHaveText("Note saved.");
  await expect(page.getByText(original)).toBeVisible();
});
