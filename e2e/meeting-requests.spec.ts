import { expect, test, type Page } from "@playwright/test";

import { openPerson, signIn, switchUser } from "./helpers";

/**
 * NET-06-3: the main meeting flow, end to end. Seed buyer "Sample Attendee 01" asks seed speaker
 * "Sample Attendee 04" for a free time, 04 accepts, and the meeting is on both agendas with the
 * same time and an automatically assigned table. The message is written as HTML on purpose: it
 * must show as plain text and nothing in it may run. The test ends by cancelling the meeting from
 * the agenda, so the slot and the table are free again and the test can run again.
 *
 * Needs the local stack with supabase/seed.sql (fake data only, see docs/modules/NET-02.md): 01 is
 * a buyer, 04 a speaker (buyer <-> speaker is allowed), the event is open, and the sign-in codes
 * arrive in Mailpit. The seed's meeting times are fixed dates (10 and 11 Dec 2026): the request
 * form only offers times that have not started yet, so run `npm run db:reset` while at least one
 * seed slot is still in the future.
 */
const SENDER_EMAIL = "attendee01@example.ph";
const RECEIVER_EMAIL = "attendee04@example.ph";
const SENDER = "Sample Attendee 01";
const RECEIVER = "Sample Attendee 04";

/** The meeting, as the agenda lists it: a list item that names the other person. */
const meetingWith = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name }) }).filter({ hasText: "With" });

async function expectNothingRan(page: Page) {
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
}

test("a buyer requests a meeting, the speaker accepts, and both see it on their agendas", async ({ page }, testInfo) => {
  // One marker per run and project, so earlier runs (kept as accepted or cancelled requests) never match.
  const marker = `e2e-${testInfo.project.name}-${Date.now()}`;
  const HOSTILE_MESSAGE = `Sample hello ${marker} <img src=x onerror="window.__xss = 1"><script>window.__xss = 2</script>`;

  // No script from a message may open a dialog (alert, confirm, prompt).
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });

  // 1. The buyer opens the speaker's profile and asks for a meeting.
  await signIn(page, SENDER_EMAIL);
  await openPerson(page, RECEIVER);
  await page.getByRole("link", { name: "Request meeting" }).click();
  await expect(page).toHaveURL(/\/requests\?to=/);
  // The request dialog (NET-06-4).
  const requestDialog = page.getByRole("dialog", { name: `Request a meeting with ${RECEIVER}` });
  await expect(requestDialog).toBeVisible();

  // Free times are radio buttons; take the last one, the one furthest in the future.
  const radios = requestDialog.getByRole("radio");
  await expect(radios.first(), "no free time left in the seed: run `npm run db:reset` before the seed's dates are over").toBeAttached();
  const lastSlot = requestDialog.locator('[data-slot="slot-picker-scroll"] label').last();
  const timeLabel = ((await lastSlot.textContent()) ?? "").trim(); // for example "2:40–3:00 PM"
  expect(timeLabel).toMatch(/^\d{1,2}:\d{2}(?: [AP]M)?–\d{1,2}:\d{2} [AP]M$/);
  await lastSlot.click();
  await requestDialog.getByLabel("Message (optional)").fill(HOSTILE_MESSAGE);
  await requestDialog.getByRole("button", { name: `Send request to ${RECEIVER}` }).click();

  // The Sent list shows it as pending, with the message as plain text.
  await expect(page).toHaveURL(/\/requests\?result=sent/);
  await expect(page.getByRole("status").filter({ hasText: "Request sent." })).toBeVisible();
  const sent = page.getByRole("list", { name: "Requests you sent" }).getByRole("listitem").filter({ hasText: marker });
  await expect(sent).toHaveCount(1);
  await expect(sent.getByText("Pending")).toBeVisible();
  await expect(sent.getByText(HOSTILE_MESSAGE)).toBeVisible();
  await expect(sent.locator("img, script")).toHaveCount(0);
  await expectNothingRan(page);
  await expect(sent.getByRole("button", { name: /Accept/ })).toHaveCount(0); // the sender cannot accept

  // 2. The speaker sees it in the Inbox, still as text, and accepts.
  await switchUser(page, RECEIVER_EMAIL);
  await page.goto("/requests");
  const received = page.getByRole("list", { name: "Requests you received" }).getByRole("listitem").filter({ hasText: marker });
  await expect(received).toHaveCount(1);
  await expect(received.getByText(HOSTILE_MESSAGE)).toBeVisible();
  await expect(received.locator("img, script")).toHaveCount(0);
  await expectNothingRan(page);
  await received.getByRole("button", { name: `Accept the request from ${SENDER}` }).click();

  await expect(page).toHaveURL(/\/requests\?result=accepted/);
  await expect(page.getByRole("status").filter({ hasText: "Accepted." })).toBeVisible();
  const accepted = page.getByRole("list", { name: "Requests you received" }).getByRole("listitem").filter({ hasText: marker });
  await expect(accepted.getByText("Accepted", { exact: true })).toBeVisible();
  const table = ((await accepted.getByText(/^Meeting at /).textContent()) ?? "").replace("Meeting at ", "").trim();
  expect(table).not.toBe("");

  // 3. The meeting is on the speaker's agenda, with the time and the table the speaker was shown.
  await page.goto("/agenda");
  await expect(page.getByRole("heading", { name: "My agenda" })).toBeVisible();
  const speakerEntry = meetingWith(page, SENDER).filter({ hasText: timeLabel });
  await expect(speakerEntry).toHaveCount(1);
  await expect(speakerEntry).toContainText(table);

  // 4. ... and on the buyer's agenda, with the same time and table.
  await switchUser(page, SENDER_EMAIL);
  await page.goto("/agenda");
  const buyerEntry = meetingWith(page, RECEIVER).filter({ hasText: timeLabel });
  await expect(buyerEntry).toHaveCount(1);
  await expect(buyerEntry).toContainText(table);
  await expect(buyerEntry.getByRole("button", { name: `Cancel the meeting with ${RECEIVER}` })).toBeVisible();
  await expect(buyerEntry.getByRole("link", { name: `Propose new time for the meeting with ${RECEIVER}` })).toBeVisible();

  // 5. Cleanup, and the cancel flow: the buyer cancels; the speaker sees it as cancelled.
  await buyerEntry.getByRole("button", { name: `Cancel the meeting with ${RECEIVER}` }).click();
  const dialog = page.getByRole("dialog", { name: `Cancel your meeting with ${RECEIVER}?` });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel meeting" }).click();
  await expect(page).toHaveURL(/\/agenda\?result=cancelled/);
  await expect(meetingWith(page, RECEIVER).filter({ hasText: timeLabel })).toHaveCount(0);

  await switchUser(page, RECEIVER_EMAIL);
  await page.goto("/agenda");
  await expect(meetingWith(page, SENDER).filter({ hasText: timeLabel })).toHaveCount(0);
  // Earlier runs (and the NET-06-4 polish spec) leave cancelled meetings at the same time: any one will do.
  await expect(page.getByRole("list", { name: "Cancelled meetings" }).getByText(new RegExp(`${SENDER}.*${timeLabel}`)).first()).toBeVisible();
  await expectNothingRan(page);
  expect(dialogs).toEqual([]);
});
