import { expect, test, type Page } from "@playwright/test";

import { openPerson, signIn, switchUser } from "./helpers";
import { expectNoSeriousViolations } from "./support/axe";

/**
 * NET-06-5 (stretch): request limits and organizer booking, at 375 px (project "mobile-375") and
 * 1440 px ("desktop-1440"). axe must report no critical or serious issues on the limit settings and on
 * the organizer booking form.
 *
 * Needs the local stack with supabase/seed.sql (fake data only): organizer01 is the owner and
 * organizer02 is staff of the sample organization; attendee06 (buyer) may ask attendee04 (speaker) and
 * attendee02 (seller); attendees 03 and 04 are joined. Like the other meeting specs, the booking form
 * and the request dialog only offer times that have not ended yet: run `npm run db:reset` while at
 * least one seed slot is still in the future. Every test puts the limits and the meetings back as the
 * seed has them, so the specs can run again.
 */
const OWNER = "organizer01@example.com";
const STAFF = "organizer02@example.com";
const BUYER_EMAIL = "attendee06@example.ph";
const SPEAKER = "Sample Attendee 04";
const SELLER = "Sample Attendee 02";
const FIRST = "Sample Attendee 03";
const SECOND = "Sample Attendee 04";
const FIRST_EMAIL = "attendee03@example.ph";
const EVENT = "e0000000-0000-4000-8000-000000000001";

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

async function setLimits(page: Page, perDay: string, pending: string) {
  await page.goto(`/organize/meetings/limits?event=${EVENT}`);
  await page.getByLabel("Requests per attendee per day").fill(perDay);
  await page.getByLabel("Pending requests at once").fill(pending);
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText(/^Limits (saved|removed)\./)).toBeVisible();
}

test("axe: the limit settings (owner and staff) and the booking form have no critical or serious issues", async ({ page }, info) => {
  await signIn(page, OWNER);

  await page.goto(`/organize/meetings/limits?event=${EVENT}`);
  await expect(page.getByRole("heading", { name: "Request limits", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Requests per attendee per day")).toBeEnabled();
  await settle(page);
  await expectNoSeriousViolations(page, "request limits (owner)", info);

  // Errors are announced and still accessible.
  await page.getByLabel("Requests per attendee per day").fill("0");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText(/Requests per day: enter a number from 1 to 100/)).toBeVisible();
  await expectNoSeriousViolations(page, "request limits (with an error)", info);

  await page.goto(`/organize/meetings/book?event=${EVENT}`);
  await expect(page.getByRole("heading", { name: "Book a meeting", level: 1 })).toBeVisible();
  await settle(page);
  await expectNoSeriousViolations(page, "organizer booking form", info);
  if (await page.getByLabel("First attendee").isVisible()) {
    await page.getByRole("button", { name: "Book meeting" }).click();
    await expect(page.getByText("Choose the first attendee.")).toBeVisible();
    await expectNoSeriousViolations(page, "organizer booking form (with errors)", info);
  }

  await switchUser(page, STAFF);
  await page.goto(`/organize/meetings/limits?event=${EVENT}`);
  await expect(page.getByLabel("Requests per attendee per day")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save limits" })).toHaveCount(0);
  await expect(page.getByText("Only owners and admins can change the request limits.")).toBeVisible();
  await settle(page);
  await expectNoSeriousViolations(page, "request limits (staff, read-only)", info);
});

test("the pending-requests limit names itself when an attendee goes over it", async ({ page }, testInfo) => {
  const marker = `e2e-limit-${testInfo.project.name}-${Date.now()}`;

  await signIn(page, OWNER);
  await setLimits(page, "", "1");
  await page.reload();
  await expect(page.getByLabel("Pending requests at once")).toHaveValue("1");
  await expect(page.getByLabel("Requests per attendee per day")).toHaveValue("");

  async function request(name: string) {
    await openPerson(page, name);
    await page.getByRole("link", { name: "Request meeting" }).click();
    const dialog = page.getByRole("dialog", { name: `Request a meeting with ${name}` });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio").first(), "no free time left in the seed: run `npm run db:reset`").toBeAttached();
    await dialog.locator('[data-slot="slot-picker-scroll"] label').last().click();
    await dialog.getByLabel("Message (optional)").fill(marker);
    await dialog.getByRole("button", { name: `Send request to ${name}` }).click();
    return dialog;
  }

  try {
    await switchUser(page, BUYER_EMAIL);
    await request(SPEAKER);
    await expect(page).toHaveURL(/\/requests\?result=sent/);

    // The second one is over the limit: a message that names the limit, nothing is sent.
    const dialog = await request(SELLER);
    await expect(dialog.getByText(/limit of 1 pending request at once/)).toBeVisible();
    await page.goto("/requests");
    await expect(page.getByRole("list", { name: "Requests you sent" }).getByRole("listitem").filter({ hasText: marker })).toHaveCount(1);
  } finally {
    // Put things back: withdraw the request, then remove the limit.
    await switchUser(page, BUYER_EMAIL);
    await page.goto("/requests");
    const sent = page.getByRole("list", { name: "Requests you sent" }).getByRole("listitem").filter({ hasText: marker });
    while ((await sent.count()) > 0) {
      await sent.first().getByRole("button", { name: `Cancel request to ${SPEAKER}` }).click();
      await expect(page.getByRole("status").filter({ hasText: "Request cancelled." })).toBeVisible();
      await page.goto("/requests");
    }
    await switchUser(page, OWNER);
    await setLimits(page, "", "");
  }
});

test("an organizer books a meeting for two attendees; both see it, marked as booked by the organizer", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto(`/organize/meetings/book?event=${EVENT}`);
  await expect(page.getByLabel("First attendee"), "no upcoming time slot in the seed: run `npm run db:reset`").toBeVisible();

  // Options read "Name (company, group)": pick by the name, whatever the rest says.
  const optionValue = async (label: string, name: string) =>
    (await page.getByLabel(label).locator("option", { hasText: name }).first().getAttribute("value")) ?? "";
  await page.getByLabel("First attendee").selectOption(await optionValue("First attendee", FIRST));
  await page.getByLabel("Second attendee").selectOption(await optionValue("Second attendee", SECOND));
  const slots = page.getByLabel("Time slot").locator("option");
  await page.getByLabel("Time slot").selectOption({ index: (await slots.count()) - 1 });
  await page.getByRole("button", { name: "Book meeting" }).click();

  const done = page.getByText(new RegExp(`^Booked ${FIRST} and ${SECOND} on .* at Table`));
  await expect(done).toBeVisible();
  const when = ((await done.textContent()) ?? "").match(/on (.*?) at /)?.[1] ?? "";
  const time = when.split(", ")[1] ?? "";

  // The organizer's table says so.
  await page.goto(`/organize/meetings?event=${EVENT}`);
  await expect(page.getByText("Booked by organizer").first()).toBeVisible();

  // Both attendees see it on their agenda.
  for (const [email, other] of [
    [FIRST_EMAIL, SECOND],
    ["attendee04@example.ph", FIRST],
  ] as const) {
    await switchUser(page, email);
    await page.goto("/agenda");
    const entry = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("link", { name: other }) })
      .filter({ hasText: "With" })
      .filter({ hasText: time });
    await expect(entry).toHaveCount(1);
    await expect(entry.getByText("Booked by organizer")).toBeVisible();

    // Cleanup: the first attendee cancels, which frees the slot and the table again.
    if (email === FIRST_EMAIL) {
      await entry.getByRole("button", { name: `Cancel the meeting with ${other}` }).click();
      await page.getByRole("dialog", { name: `Cancel your meeting with ${other}?` }).getByRole("button", { name: "Cancel meeting" }).click();
      await expect(page).toHaveURL(/\/agenda\?result=cancelled/);
    }
  }
});
