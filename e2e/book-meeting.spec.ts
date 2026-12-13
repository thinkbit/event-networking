import { expect, test, type Page } from "@playwright/test";

import { asUserError, asUserValue, queryRows, runSql } from "./support/db";
import { signIn, switchUser } from "./helpers";

/**
 * Journey 3 (JOURNEYS.md): two attendees book a meeting without double-booking.
 * Modules: NET-06, NET-05, NET-04.
 *
 * Cast, mapped onto the seed event (supabase/seed.sql; its dates are moved to start tomorrow by
 * e2e/support/shift-seed-dates.sql, so "day 1" is the seed's 10 Dec):
 *   Bea = attendee01 (buyer), Sam = attendee02 (seller), the other buyer = attendee06,
 *   a second seller = attendee04, the organizer = organizer01 (Olivia).
 * The seed has 4 tables (not 6): the "all tables taken" step fills them for one slot, with the
 * organizer's booking function, and takes one table out of use for that slot's step (restored after).
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const ID = (n: number) => `c0000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const USER = (n: number) => `b0000000-0000-4000-8000-0000000000${String(10 + n).padStart(2, "0")}`; // attendee n -> auth user
const OLIVIA_USER = "b0000000-0000-4000-8000-000000000001";
const BEA = { email: "attendee01@example.ph", name: "Sample Attendee 01", id: ID(1), user: USER(1) };
const SAM = { email: "attendee02@example.ph", name: "Sample Attendee 02", id: ID(2), user: USER(2) };
const OTHER_BUYER = { email: "attendee06@example.ph", name: "Sample Attendee 06", id: ID(6), user: USER(6) };
const OTHER_SELLER = { name: "Sample Attendee 04", id: ID(4) };

const run = Date.now().toString(36);

/** The id of the first-day slot that starts at the given local time (Asia/Manila). */
const slotId = (hhmm: string) =>
  queryRows(`select id from networking.slots where event_id = '${EVENT}' and (starts_at at time zone 'Asia/Manila')::time = '${hhmm}'
             order by starts_at limit 1`)[0][0];

const meetingWith = (page: Page, name: string) =>
  page
    .getByRole("listitem")
    .filter({ hasNot: page.getByRole("listitem") }) // the meeting itself, not the day that holds it
    .filter({ has: page.getByRole("link", { name }) })
    .filter({ hasText: "With" });

/** Opens the request dialog for a person and returns it. */
async function openRequest(page: Page, toId: string, toName: string) {
  await page.goto(`/requests?to=${toId}`);
  const dialog = page.getByRole("dialog", { name: `Request a meeting with ${toName}` });
  await expect(dialog).toBeVisible();
  return dialog;
}
const slotLabel = (dialog: ReturnType<Page["getByRole"]>, from: string) =>
  dialog.locator('[data-slot="slot-picker-scroll"] label').filter({ hasText: new RegExp(`^${from}–`) });

async function sendRequest(page: Page, to: { id: string; name: string }, from: string, message: string) {
  const dialog = await openRequest(page, to.id, to.name);
  await slotLabel(dialog, from).click();
  await dialog.getByLabel("Message (optional)").fill(message);
  await dialog.getByRole("button", { name: `Send request to ${to.name}` }).click();
  await expect(page).toHaveURL(/\/requests\?result=sent/);
}

const reminders = () => Number(queryRows(`select count(*) from networking.outbox where event_id = '${EVENT}' and template = 'meeting.reminder'`)[0][0]);
const scheduledMeetings = (attendeeId: string) =>
  Number(queryRows(`select count(*) from networking.meeting_participants where event_id = '${EVENT}' and attendee_id = '${attendeeId}' and status = 'scheduled'`)[0][0]);

test.describe.configure({ mode: "serial" });

test.describe("Journey 3: two attendees book a meeting without double-booking", () => {
  const msg = `Sample journey ${run}`;

  test("1. Bea requests 9:15 from Sam's profile: pending in her sent list and in Sam's inbox", async ({ page }) => {
    await signIn(page, BEA.email);
    await page.goto(`/directory/${SAM.id}`);
    await page.getByRole("link", { name: "Request meeting" }).click();
    await expect(page).toHaveURL(/\/requests\?to=/);
    await sendRequest(page, SAM, "9:15", msg);
    const sent = page.getByRole("list", { name: "Requests you sent" }).getByRole("listitem").filter({ hasText: msg });
    await expect(sent).toHaveCount(1);
    await expect(sent.getByText("Pending")).toBeVisible();
    await expect(sent).toContainText("9:15");

    await switchUser(page, SAM.email);
    await page.goto("/requests");
    const inbox = page.getByRole("list", { name: "Requests you received" }).getByRole("listitem").filter({ hasText: msg });
    await expect(inbox).toHaveCount(1);
    await expect(inbox.getByText("Pending")).toBeVisible();
  });

  test("2. Sam accepts: a scheduled 9:15 meeting with a table on both agendas, and reminders queued", async ({ page }) => {
    const remindersBefore = reminders();
    await signIn(page, SAM.email);
    await page.goto("/requests");
    await page.getByRole("list", { name: "Requests you received" }).getByRole("listitem").filter({ hasText: msg })
      .getByRole("button", { name: `Accept the request from ${BEA.name}` }).click();
    await expect(page).toHaveURL(/\/requests\?result=accepted/);

    await page.goto("/agenda");
    const samEntry = meetingWith(page, BEA.name).filter({ hasText: /^9:15 AM ·/ });
    await expect(samEntry).toHaveCount(1);
    await expect(samEntry).toContainText(/Table \d|Sponsor Booth/);

    await switchUser(page, BEA.email);
    await page.goto("/agenda");
    const beaEntry = meetingWith(page, SAM.name).filter({ hasText: /^9:15 AM ·/ });
    await expect(beaEntry).toHaveCount(1);
    await expect(beaEntry).toContainText(/Table \d|Sponsor Booth/);

    // Queued reminders for both attendees; nothing is ever sent.
    expect(reminders() - remindersBefore).toBe(2);
  });

  test("3. another buyer cannot pick 9:15 for Sam: the time is shown as busy", async ({ page }) => {
    await signIn(page, OTHER_BUYER.email);
    const dialog = await openRequest(page, SAM.id, SAM.name);
    await expect(slotLabel(dialog, "9:15")).toHaveCount(0); // busy for Sam: not offered
    await expect(slotLabel(dialog, "9:30")).toHaveCount(1); // a free time is
  });

  test("3a. a forced request for Sam's busy 9:15 fails with NW001", async () => {
    // Known bug thinkbit/event-networking#91: request_meeting() accepts a request for a time the other person is
    // already busy; only the accept is refused (step 3b). Reported as passed while it fails; fails once fixed.
    test.fail(true, "Open bug thinkbit/event-networking#91: request_meeting accepts a busy slot");
    const forced = asUserError(OTHER_BUYER.user, `networking.request_meeting('${SAM.id}', '${slotId("09:15")}', 'forced')`);
    expect(forced?.code).toBe("NW001");
  });

  test("3b. if such a request exists, accepting it fails with NW001 and Sam is not double-booked", async () => {
    const other = { user: USER(3), id: ID(3) };
    const requestId = asUserValue(other.user, `networking.request_meeting('${SAM.id}', '${slotId("09:15")}', 'forced ${run}')`);
    try {
      expect(asUserError(SAM.user, `networking.accept_meeting_request('${requestId}')`)?.code).toBe("NW001");
      expect(scheduledMeetings(SAM.id)).toBe(2); // 9:00 (seed) and 9:15 (step 2)
    } finally {
      asUserValue(other.user, `networking.cancel_meeting_request('${requestId}')`);
    }
  });

  test("4. every table taken at 9:45: Sam's accept fails with NW002 and no meeting is created", async ({ page }) => {
    // Bea asks for 9:45 first (pending).
    await signIn(page, BEA.email);
    await sendRequest(page, SAM, "9:45", `${msg} full`);

    // Fill the tables at 9:45 with the organizer's booking function (it ignores group rules), and take the
    // fourth table out of use for now: the seed has 4 tables, the journey's event has 6.
    const slot = slotId("09:45");
    runSql(`update networking.locations set active = false where event_id = '${EVENT}' and name = 'Table 4'`);
    try {
      for (const [a, b] of [[3, 7], [4, 9], [6, 8]]) {
        asUserValue(OLIVIA_USER, `networking.organizer_book_meeting('${ID(a)}', '${ID(b)}', '${slot}')`);
      }
      await switchUser(page, SAM.email);
      await page.goto("/requests");
      await page.getByRole("list", { name: "Requests you received" }).getByRole("listitem").filter({ hasText: `${msg} full` })
        .getByRole("button", { name: `Accept the request from ${BEA.name}` }).click();
      await expect(page.getByText("All meeting tables are taken in this time slot. Pick another slot.")).toBeVisible();
      expect(scheduledMeetings(SAM.id)).toBe(2); // the seed meeting at 9:00 and the one at 9:15, nothing at 9:45
      expect(queryRows(`select count(*) from networking.meetings where slot_id = '${slot}' and status = 'scheduled'`)[0][0]).toBe("3");
    } finally {
      runSql(`update networking.locations set active = true where event_id = '${EVENT}' and name = 'Table 4'`);
    }
  });

  test("5. Bea proposes 10:00 and Sam accepts: the meeting moves, and 9:15 is free again for both", async ({ page }) => {
    await signIn(page, BEA.email);
    await page.goto("/agenda");
    await meetingWith(page, SAM.name).filter({ hasText: /^9:15 AM ·/ }).getByRole("link", { name: `Propose new time for the meeting with ${SAM.name}` }).click();
    await page.locator('[data-slot="slot-picker-scroll"] label, label').filter({ hasText: /^10:00–/ }).first().click();
    await page.getByRole("button", { name: `Propose this time to ${SAM.name}` }).click();
    await expect(page).toHaveURL(/result=/);

    await switchUser(page, SAM.email);
    await page.goto("/requests");
    await page.getByRole("list", { name: "Requests you received" }).getByRole("listitem").filter({ hasText: "New time" }).first()
      .getByRole("button", { name: `Accept the request from ${BEA.name}` }).click();
    await expect(page).toHaveURL(/\/requests\?result=accepted/);

    await page.goto("/agenda");
    await expect(meetingWith(page, BEA.name).filter({ hasText: /^10:00 AM ·/ })).toHaveCount(1);
    await expect(meetingWith(page, BEA.name).filter({ hasText: /^9:15 AM ·/ })).toHaveCount(0);
    // 9:15 is free again for both: the request dialog offers it to a third person.
    await switchUser(page, OTHER_BUYER.email);
    const dialog = await openRequest(page, SAM.id, SAM.name);
    await expect(slotLabel(dialog, "9:15")).toHaveCount(1);
    expect(scheduledMeetings(BEA.id)).toBe(3); // 9:00 and 9:30 from the seed, plus 10:00
  });

  test("6. a seller cannot ask another seller: no Request button, and a forced request fails with NW003", async ({ page }) => {
    await signIn(page, SAM.email);
    await page.goto(`/directory/${OTHER_SELLER.id}`);
    await expect(page.getByRole("heading", { name: OTHER_SELLER.name, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Request meeting" })).toHaveCount(0);
    const forced = asUserError(SAM.user, `networking.request_meeting('${OTHER_SELLER.id}', '${slotId("09:30")}', 'forced')`);
    expect(forced?.code).toBe("NW003");
  });
});
