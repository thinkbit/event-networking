import { expect, test, type Page } from "@playwright/test";

import { openPerson, signIn, switchUser } from "./helpers";

/**
 * NET-07-3: the main messaging flow, end to end. Seed buyer "Sample Attendee 01" asks seed speaker
 * "Sample Attendee 04" for a meeting, 04 accepts, opens the chat from 01's profile and sends a
 * message, and 01 finds it in their thread with 04 (unread in the list, then in the conversation).
 * The message is written as HTML on purpose: it must show as plain text and nothing in it may run.
 * The test ends by cancelling the meeting from the agenda, so the slot is free again and the test
 * can run again (the chat history stays, which is why every run uses its own marker).
 *
 * Needs the local stack with supabase/seed.sql (fake data only), like e2e/meeting-requests.spec.ts:
 * 01 is a buyer and 04 a speaker (buyer <-> speaker may meet), the event is open, and sign-in codes
 * arrive in Mailpit. The request form only offers times that have not started yet, so run
 * `npm run db:reset` while at least one seed slot (10 and 11 Dec 2026) is still in the future.
 */
const BUYER_EMAIL = "attendee01@example.ph";
const SPEAKER_EMAIL = "attendee04@example.ph";
const BUYER = "Sample Attendee 01";
const SPEAKER = "Sample Attendee 04";

/** The meeting, as the agenda lists it: a list item that names the other person. */
const meetingWith = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name }) }).filter({ hasText: "With" });

async function expectNothingRan(page: Page) {
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
}

test("after a meeting is accepted, a message reaches the other attendee's thread", async ({ page }, testInfo) => {
  const marker = `e2e-chat-${testInfo.project.name}-${Date.now()}`;
  const MESSAGE = `Sample hello ${marker} <img src=x onerror="window.__xss = 1"><b>bold?</b>`;

  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });

  // 1. The buyer asks the speaker for a meeting. Before it is accepted there is no Message button.
  await signIn(page, BUYER_EMAIL);
  await openPerson(page, SPEAKER);
  await page.getByRole("link", { name: "Request meeting" }).click();
  const requestDialog = page.getByRole("dialog", { name: `Request a meeting with ${SPEAKER}` });
  await expect(requestDialog).toBeVisible();
  await expect(requestDialog.getByRole("radio").first(), "no free time left in the seed: run `npm run db:reset`").toBeAttached();
  const lastSlot = requestDialog.locator('[data-slot="slot-picker-scroll"] label').last();
  const timeLabel = ((await lastSlot.textContent()) ?? "").trim();
  await lastSlot.click();
  await requestDialog.getByLabel("Message (optional)").fill(`Chat test ${marker}`);
  await requestDialog.getByRole("button", { name: `Send request to ${SPEAKER}` }).click();
  await expect(page).toHaveURL(/\/requests\?result=sent/);

  // 2. The speaker accepts it.
  await switchUser(page, SPEAKER_EMAIL);
  await page.goto("/requests");
  const received = page.getByRole("list", { name: "Requests you received" }).getByRole("listitem").filter({ hasText: marker });
  await expect(received).toHaveCount(1);
  await received.getByRole("button", { name: `Accept the request from ${BUYER}` }).click();
  await expect(page).toHaveURL(/\/requests\?result=accepted/);

  // 3. Now the buyer's profile has a Message button; the speaker writes from there.
  await openPerson(page, BUYER);
  await page.getByRole("link", { name: "Message", exact: true }).click();
  await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: BUYER, exact: true })).toBeVisible();
  const speakerLog = page.getByRole("log", { name: `Conversation with ${BUYER}` });
  await page.getByLabel(`Message to ${BUYER}`).fill(MESSAGE);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(speakerLog.getByText(MESSAGE)).toBeVisible();
  await expect(page.getByLabel(`Message to ${BUYER}`)).toHaveValue(""); // the composer is cleared after sending
  await expect(speakerLog.locator("img, b, script")).toHaveCount(0);
  await expectNothingRan(page);

  // 4. The buyer sees it: unread in the list, then in the thread with the speaker, as plain text.
  await switchUser(page, BUYER_EMAIL);
  await page.goto("/messages");
  const threadLink = page.getByRole("link", { name: new RegExp(`^${SPEAKER}\\s*, \\d+ unread messages?, open conversation$`) });
  await expect(threadLink).toBeVisible();
  await threadLink.click();
  const buyerLog = page.getByRole("log", { name: `Conversation with ${SPEAKER}` });
  await expect(buyerLog.getByText(MESSAGE)).toBeVisible();
  await expect(buyerLog.getByText(`${SPEAKER}:`).last()).toBeAttached(); // read out as theirs, not "You:"
  await expect(buyerLog.locator("img, b, script")).toHaveCount(0);
  await expectNothingRan(page);

  // Opening the thread marked it read: the list no longer counts it as unread.
  await page.goto("/messages");
  await expect(page.getByRole("link", { name: new RegExp(`^${SPEAKER}\\s*, open conversation$`) })).toBeVisible();

  // 5. Cleanup: the buyer cancels the meeting so the slot is free for the next run.
  await page.goto("/agenda");
  const entry = meetingWith(page, SPEAKER).filter({ hasText: timeLabel });
  await expect(entry).toHaveCount(1);
  await entry.getByRole("button", { name: `Cancel the meeting with ${SPEAKER}` }).click();
  const cancelDialog = page.getByRole("dialog", { name: `Cancel your meeting with ${SPEAKER}?` });
  await cancelDialog.getByRole("button", { name: "Cancel meeting" }).click();
  await expect(page).toHaveURL(/\/agenda\?result=cancelled/);
  expect(dialogs).toEqual([]);
});
