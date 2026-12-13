import { expect, test, type Page } from "@playwright/test";

import { asUserError, queryRows } from "./support/db";
import { openPerson, signIn, switchUser } from "./helpers";

/**
 * Journey 5 (JOURNEYS.md): safety, hide, block and report. Modules: NET-02, NET-04, NET-06, NET-07
 * (the optional steps 2 to 4 need the NET-02 Stretch, which is merged).
 *
 * Cast, mapped onto the seed event: Bea = attendee01 (buyer), Sam = attendee02 (seller), a person who does not
 * match Sam = attendee06, the person Bea blocks = attendee05 (a sponsor Bea has a meeting with), the person Bea
 * reports and Olivia removes = attendee03, Olivia = organizer01.
 * This journey removes an attendee, so it runs last and on a freshly reset database.
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const ID = (n: number) => `c0000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const USER = (n: number) => `b0000000-0000-4000-8000-0000000000${String(10 + n).padStart(2, "0")}`;
const email = (n: number) => `attendee${String(n).padStart(2, "0")}@example.ph`;
const name = (n: number) => `Sample Attendee ${String(n).padStart(2, "0")}`;
const OLIVIA = "organizer01@example.com";
const run = Date.now().toString(36);

const slotId = (hhmm: string) =>
  queryRows(`select id from networking.slots where event_id = '${EVENT}' and (starts_at at time zone 'Asia/Manila')::time = '${hhmm}' order by starts_at limit 1`)[0][0];

async function directoryHas(page: Page, who: number): Promise<boolean> {
  await page.goto("/directory");
  await page.getByLabel("Search by name, company or title").locator("visible=true").fill(name(who));
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("heading", { name: /People|Directory/ }).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  return (await page.getByRole("link", { name: new RegExp(name(who)) }).count()) > 0;
}

/** The form's own "Visibility saved." message does not stay on screen, so the saved value is read from the database. */
const expectVisibility = (who: number, value: string) =>
  expect.poll(() => queryRows(`select visibility from networking.attendees where id = '${ID(who)}'`)[0]?.[0]).toBe(value);

test.describe.configure({ mode: "serial" });

test.describe("Journey 5: safety, hide, block and report", () => {
  test("1. Sam sets his visibility to matches: gone for people he does not match, still there for Bea", async ({ page }) => {
    await signIn(page, email(2));
    await page.goto("/profile");
    await page.getByRole("radio", { name: /Only people I match with/ }).check();
    await page.getByRole("button", { name: "Save visibility" }).click();
    await expectVisibility(2, "matches");

    await switchUser(page, email(6)); // does not match Sam: no shared tags
    expect(await directoryHas(page, 2)).toBe(false);
    await switchUser(page, email(1)); // Bea matches Sam (she looks for what he offers)
    expect(await directoryHas(page, 2)).toBe(true);
  });

  test("2. Bea blocks a person: they vanish from each other's directory and recommendations; requests and messages fail with NW003", async ({ page }) => {
    await signIn(page, email(1));
    await openPerson(page, name(5));
    await page.getByRole("button", { name: "Block", exact: true }).click();
    await page.getByRole("button", { name: `Block ${name(5)}` }).click();
    await expect(page).toHaveURL(/\/profile\/blocked/);
    await expect(page.getByRole("list", { name: "Blocked people" }).getByText(name(5))).toBeVisible();

    expect(await directoryHas(page, 5)).toBe(false);
    await page.goto("/recommendations");
    await expect(page.getByRole("heading", { name: "Recommended for you" })).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(name(5)) })).toHaveCount(0);

    await switchUser(page, email(5));
    expect(await directoryHas(page, 1)).toBe(false);
    await page.goto("/recommendations");
    await expect(page.getByRole("link", { name: new RegExp(name(1)) })).toHaveCount(0);

    // Forced calls, in both directions. (Bea and the sponsor have a meeting, so only the block stops a message.)
    const slot = slotId("11:00");
    expect(asUserError(USER(1), `networking.request_meeting('${ID(5)}', '${slot}', 'forced')`)?.code).toBe("NW003");
    expect(asUserError(USER(5), `networking.request_meeting('${ID(1)}', '${slot}', 'forced')`)?.code).toBe("NW003");
    expect(asUserError(USER(1), `networking.send_message('${ID(5)}', 'forced')`)?.code).toBe("NW003");
    expect(asUserError(USER(5), `networking.send_message('${ID(1)}', 'forced')`)?.code).toBe("NW003");
  });

  test("3. Bea reports a profile as spam with a note: the reported person is not told, Olivia sees it in the review queue", async ({ page }) => {
    const note = `Sample journey report ${run}`;
    await signIn(page, email(1));
    await openPerson(page, name(3));
    await page.getByRole("button", { name: "Report", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: /Spam/ }).check();
    await dialog.getByLabel("Note for the organizers (optional)").fill(note);
    await dialog.getByRole("button", { name: "Send report" }).click();
    await expect(dialog.getByRole("heading", { name: "Report sent" })).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();

    await switchUser(page, email(3));
    for (const path of ["/profile", "/messages", "/requests"]) {
      await page.goto(path);
      await expect(page.getByText(note)).toHaveCount(0);
      await expect(page.getByText(/reported/i)).toHaveCount(0);
    }

    await switchUser(page, OLIVIA);
    await page.goto("/organize/reports");
    const card = page.getByRole("listitem").filter({ hasText: note });
    await expect(card).toBeVisible();
    await expect(card.getByText(`Spam: ${name(3)}`)).toBeVisible();
  });

  test("4. Olivia marks the report actioned and removes the attendee: they lose the directory, requests and messages", async ({ page }) => {
    const note = `Sample journey report ${run}`;
    await signIn(page, OLIVIA);
    await page.goto("/organize/reports");
    const card = page.getByRole("listitem").filter({ hasText: note });
    await card.getByLabel(new RegExp(`Also remove ${name(3)}`)).check();
    await card.getByRole("button", { name: "Mark actioned" }).click();
    await expect(page.getByRole("status").filter({ hasText: /actioned/i })).toBeVisible();
    expect(queryRows(`select status from networking.attendees where id = '${ID(3)}'`)).toEqual([["removed"]]);

    // The removed attendee has no event any more: no directory, no requests, no messages.
    await switchUser(page, email(3));
    for (const path of ["/directory", "/requests", "/messages"]) {
      await page.goto(path);
      await expect(page.getByText(/Join an event/i).first(), `${path} is closed to a removed attendee`).toBeVisible();
    }
    const slot = slotId("11:00");
    expect(asUserError(USER(3), `networking.request_meeting('${ID(2)}', '${slot}', 'forced')`)?.code).toBeTruthy();
    expect(asUserError(USER(3), `networking.send_message('${ID(4)}', 'forced')`)?.code).toBeTruthy();
  });

  test("5. Sam sets visibility to hidden: gone for other attendees and organizers still see him; his meetings stay", async ({ page }) => {
    await signIn(page, email(2));
    await page.goto("/profile");
    await page.getByRole("radio", { name: /Hidden/ }).check();
    await page.getByRole("button", { name: "Save visibility" }).click();
    await expectVisibility(2, "hidden");

    // An attendee who has no request or meeting with Sam no longer finds him in the directory or search.
    await switchUser(page, email(6));
    expect(await directoryHas(page, 2)).toBe(false);
    await switchUser(page, email(4));
    expect(await directoryHas(page, 2)).toBe(false);

    // His existing meeting stays on Bea's agenda.
    await switchUser(page, email(1));
    await page.goto("/agenda");
    await expect(page.getByRole("link", { name: name(2) }).first()).toBeVisible();

    // Organizers still see him.
    await switchUser(page, OLIVIA);
    await page.goto(`/organize/attendees?event=${EVENT}`);
    await expect(page.getByRole("table", { name: /Invite list of/ }).getByRole("row").filter({ hasText: name(2) })).toHaveCount(1);
  });

  test("5b. Sam is gone from the directory and search for everyone but organizers, also for Bea who has a meeting with him", async ({ page }) => {
    // Known bug thinkbit/event-networking#92: a hidden attendee is still found by anyone they have a meeting or request
    // with (the profile page says so on purpose), while JOURNEYS.md says "everyone but organizers". Reported as passed
    // while it fails; fails once the app and the journey agree.
    test.fail(true, "Open bug thinkbit/event-networking#92: hidden attendees stay visible to people they have a meeting with");
    await signIn(page, email(1));
    expect(await directoryHas(page, 2)).toBe(false);
  });
});
