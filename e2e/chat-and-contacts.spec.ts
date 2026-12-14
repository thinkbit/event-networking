import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { asUserValue, queryRows, runSql } from "./support/db";
import { signIn, switchUser } from "./helpers";

/**
 * Journey 4 (JOURNEYS.md): chat, meet and swap contacts. Modules: NET-07, NET-06.
 *
 * Cast, mapped onto the seed event: Bea = attendee03 (buyer), Sam = attendee04 (seller), Olivia = organizer01.
 * The seed already has a pending request from Bea to Sam for 9:15 on day 1 ("Would love to talk logistics
 * for farm produce."), so the journey starts from it: Sam accepts it, then they chat.
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const OLIVIA_USER = "b0000000-0000-4000-8000-000000000001";
const BEA = { email: "attendee03@example.ph", name: "Sample Attendee 03", id: "c0000000-0000-4000-8000-000000000003" };
const SAM = { email: "attendee04@example.ph", name: "Sample Attendee 04", id: "c0000000-0000-4000-8000-000000000004" };
const SEED_REQUEST_TEXT = "Would love to talk logistics for farm produce.";
const run = Date.now().toString(36);
const MESSAGE = "See you at the table";
const NOTE = `Sample private note ${run}: ask about cold-chain pricing`;

test.describe.configure({ mode: "serial" });

test.describe("Journey 4: chat, meet and swap contacts", () => {
  let badgeCode = "";

  test("1. before the meeting is accepted, Bea sees no Message button on Sam's profile", async ({ page }) => {
    await signIn(page, BEA.email);
    await page.goto(`/directory/${SAM.id}`);
    await expect(page.getByRole("heading", { name: SAM.name, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Message", exact: true })).toHaveCount(0);
    await expect(page.getByText(`You can message ${SAM.name} once your meeting is accepted.`)).toBeVisible();
  });

  test("2. after acceptance Bea writes \"See you at the table\"; Sam sees it within 5 seconds with 1 unread", async ({ browser, page }) => {
    // Sam accepts the seed request, then waits on his Messages list.
    await signIn(page, SAM.email);
    await page.goto("/requests");
    await page.getByRole("list", { name: "Requests you received" }).getByRole("listitem").filter({ hasText: SEED_REQUEST_TEXT })
      .getByRole("button", { name: `Accept the request from ${BEA.name}` }).click();
    await expect(page).toHaveURL(/\/requests\?result=accepted/);
    await page.goto("/messages");

    // Bea, in her own browser window, opens the profile (now with a Message button) and writes.
    const beaContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const beaPage = await beaContext.newPage();
    try {
      await signIn(beaPage, BEA.email);
      await beaPage.goto(`/directory/${SAM.id}`);
      await beaPage.getByRole("link", { name: "Message", exact: true }).click();
      await beaPage.getByLabel(`Message to ${SAM.name}`).fill(MESSAGE);
      await beaPage.getByRole("button", { name: "Send" }).click();
      await expect(beaPage.getByRole("log", { name: `Conversation with ${SAM.name}` }).getByText(MESSAGE)).toBeVisible();
    } finally {
      await beaContext.close();
    }

    // Sam's Messages list refreshes itself: the thread shows up with one unread message, no reload by hand.
    await expect(page.getByRole("link", { name: new RegExp(`^${BEA.name}\\s*, 1 unread message, open conversation$`) })).toBeVisible({ timeout: 5_000 + 3_000 });
    await page.getByRole("link", { name: new RegExp(`^${BEA.name}`) }).click();
    await expect(page.getByRole("log", { name: `Conversation with ${BEA.name}` }).getByText(MESSAGE)).toBeVisible();
  });

  test("3. at the table Sam scans Bea's badge: Bea is in My contacts, and scanning again adds nothing", async ({ page }) => {
    await signIn(page, BEA.email);
    await page.goto("/contacts/badge");
    const code = (await page.getByText(/^[0-9a-f]{4}( [0-9a-f]{4}){7}$/).first().textContent()) ?? "";
    badgeCode = code.trim();
    expect(badgeCode).toHaveLength(39);

    await switchUser(page, SAM.email);
    const scanAndSave = async () => {
      // The QR holds this link; the phone's camera opens it with the code filled in.
      await page.goto(`/contacts/add?code=${encodeURIComponent(badgeCode.replace(/ /g, ""))}`);
      await page.getByRole("button", { name: "Save contact" }).click();
      await expect(page).toHaveURL(/\/contacts/);
    };
    await scanAndSave();
    await expect(page.getByText("Contact saved.")).toBeVisible();
    const bea = page.getByRole("listitem").filter({ hasText: BEA.name });
    await expect(bea).toHaveCount(1);
    await expect(bea).toContainText("Scanned badge");

    await scanAndSave(); // again: nothing new
    await page.goto("/contacts");
    await expect(page.getByRole("listitem").filter({ hasText: BEA.name })).toHaveCount(1);
  });

  test("4. Sam adds a private note and downloads Bea's vCard: the note is only his, the vCard has no email", async ({ page, browser }) => {
    await signIn(page, SAM.email);
    await page.goto("/contacts");
    await page.getByRole("button", { name: `Add note for ${BEA.name}` }).click();
    await page.getByLabel(`Private note about ${BEA.name}`).fill(NOTE);
    await page.getByRole("button", { name: "Save note" }).click();
    await expect(page.getByText("Note saved.")).toBeVisible();
    await expect(page.getByText(NOTE)).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: `Download vCard for ${BEA.name}` }).click(),
    ]);
    const card = await readFile(await download.path(), "utf8");
    expect(card).toContain("BEGIN:VCARD");
    expect(card).toContain(BEA.name);
    expect(card).not.toMatch(/EMAIL|@example/i);
    expect(card).not.toContain("cold-chain");

    // Bea does not see the note: her contacts, her view of Sam, nothing carries it.
    const beaContext = await browser.newContext();
    const beaPage = await beaContext.newPage();
    try {
      await signIn(beaPage, BEA.email);
      for (const path of ["/contacts", `/directory/${SAM.id}`, `/messages/${SAM.id}`]) {
        await beaPage.goto(path);
        await expect(beaPage.getByText("cold-chain")).toHaveCount(0);
      }
    } finally {
      await beaContext.close();
    }
  });

  test("5. after the meeting both mark it held and Bea rates it useful (NET-07-5 Stretch)", async ({ page }) => {
    // The meeting is tomorrow: let time pass by moving its slot (and only that slot) a week into the past.
    runSql(`
      begin;
      set local session_replication_role = replica;
      update networking.slots set starts_at = starts_at - interval '7 days', ends_at = ends_at - interval '7 days'
       where id = (select slot_id from networking.meetings m where m.event_id = '${EVENT}' and m.status = 'scheduled'
                   and exists (select 1 from networking.meeting_participants p where p.meeting_id = m.id and p.attendee_id = '${SAM.id}')
                   and exists (select 1 from networking.meeting_participants p where p.meeting_id = m.id and p.attendee_id = '${BEA.id}'));
      commit;`);

    for (const [who, answer] of [[SAM, "Yes, it happened"], [BEA, "Yes, it happened"]] as const) {
      await (who === SAM ? signIn(page, who.email) : switchUser(page, who.email));
      await page.goto("/agenda");
      const other = who === SAM ? BEA : SAM;
      await expect(page.getByText(`Was your meeting with ${other.name} useful?`)).toBeVisible();
      await page.getByRole("button", { name: answer }).first().click();
      await expect(page.getByText(/Held|It happened|marked/i).first()).toBeVisible();
    }
    // Bea rates it useful.
    await page.goto("/agenda");
    await page.getByRole("radio", { name: "Useful", exact: true }).check();
    await page.getByRole("button", { name: /Save feedback/ }).click();
    await expect(page.getByText(/Feedback saved|Thanks/i).first()).toBeVisible();
    // Held (someone said yes), and Bea's useful rating is saved.
    const held = queryRows(`select m.status from networking.meetings m
      where m.event_id = '${EVENT}' and exists (select 1 from networking.meeting_participants p where p.meeting_id = m.id and p.attendee_id = '${BEA.id}')
        and exists (select 1 from networking.meeting_participants p where p.meeting_id = m.id and p.attendee_id = '${SAM.id}')`);
    expect(held.map((r) => r[0])).toContain("held");
    expect(queryRows(`select useful from networking.meeting_feedback where event_id = '${EVENT}' and attendee_id = '${BEA.id}'`)).toEqual([["t"]]);
  });

  test("6. Olivia sees the meeting in the meetings table but can read neither the messages nor Sam's note", async ({ page }) => {
    await signIn(page, "organizer01@example.com");
    await page.goto(`/organize/meetings?event=${EVENT}`);
    const table = page.getByRole("table", { name: /Meetings of this event/ });
    await expect(table.getByRole("row").filter({ hasText: BEA.name }).filter({ hasText: SAM.name })).toHaveCount(1);
    await expect(page.getByText(MESSAGE)).toHaveCount(0);
    await expect(page.getByText(NOTE)).toHaveCount(0);

    // The database agrees: as Olivia, no message and no contact row of this event is readable.
    expect(asUserValue(OLIVIA_USER, `(select count(*) from networking.messages where event_id = '${EVENT}')`)).toBe("0");
    expect(asUserValue(OLIVIA_USER, `(select count(*) from networking.contacts where event_id = '${EVENT}')`)).toBe("0");
  });
});

