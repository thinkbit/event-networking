import { expect, test } from "@playwright/test";

import { queryRows } from "./support/db";
import { signIn } from "./helpers";

/**
 * Journey 1 (JOURNEYS.md): the organizer sets up the event, the people and the schedule.
 * Modules: NET-01, NET-03, NET-05. Olivia = organizer01@example.com (owner), Paolo = organizer02@example.com (staff).
 *
 * The journey creates its own event ("Sample Tech Expo ..." with a run marker), so it never touches the
 * seed event and can run next to the other journeys. The dates are far in the future so they never expire.
 */
const OLIVIA = "organizer01@example.com";
const PAOLO = "organizer02@example.com";

test.describe.configure({ mode: "serial" });

test.describe("Journey 1: organizer sets up the event, people and schedule", () => {
  const run = Date.now().toString(36);
  const eventName = `Sample Tech Expo 2026 ${run}`;
  let eventId = "";

  test("1. Olivia signs in and creates the event as a draft", async ({ page }) => {
    // Known bug thinkbit/event-networking#89: creating an event from the form fails for every organizer. Playwright
    // reports this step as passed while it fails, and as failed once the bug is fixed (remove test.fail then).
    test.fail(true, "Open bug thinkbit/event-networking#89: creating an event from the form fails");
    try {
      await signIn(page, OLIVIA);
      await page.goto("/organize/events/new");
      await page.getByLabel("Event name").fill(eventName);
      await page.getByLabel("Start date").fill("2030-12-10");
      await page.getByLabel("End date").fill("2030-12-11");
      await page.getByLabel("Venue").fill("Sample Convention Hall");
      await expect(page.getByLabel("Time zone")).toHaveValue("Asia/Manila");
      await page.getByRole("button", { name: "Create event" }).click();

      await expect(page).toHaveURL(/\/organize\/events\/[0-9a-f-]{36}/);
      eventId = page.url().match(/events\/([0-9a-f-]{36})/)![1];
      await expect(page.getByRole("heading", { name: eventName })).toBeVisible();

      // Expected: a draft in /organize/events.
      await page.goto("/organize/events");
      const row = page.getByRole("link", { name: new RegExp(eventName) });
      await expect(row).toBeVisible();
      await expect(row).toContainText("Draft");
    } finally {
      // The next steps need the event: while the bug is open, create the same draft event directly.
      if (!eventId) {
        eventId = queryRows(`insert into networking.events (org_id, slug, name, starts_on, ends_on, time_zone, venue)
          values ('a0000000-0000-4000-8000-000000000001', 'sample-tech-expo-2026-${run}', '${eventName}', '2030-12-10', '2030-12-11', 'Asia/Manila', 'Sample Convention Hall') returning id`)[0][0];
      }
    }
  });

  test("2. tag categories Industry and Topic with 5 tags each, and 4 groups", async ({ page }) => {
    await signIn(page, OLIVIA);
    await page.goto(`/organize/interests?event=${eventId}`);

    const categories = { Industry: ["Fintech", "Agritech", "E-commerce", "Logistics", "Healthtech"], Topic: ["AI", "Cloud hosting", "Payments", "Cybersecurity", "Data privacy"] };
    for (const [category, tags] of Object.entries(categories)) {
      await page.getByLabel("New category").fill(category);
      await page.getByRole("button", { name: "Add category" }).click();
      await expect(page.getByLabel(`New tag in ${category}`)).toBeVisible();
      for (const tag of tags) {
        const input = page.getByLabel(`New tag in ${category}`);
        await input.fill(tag);
        await input.locator("xpath=ancestor::form").getByRole("button", { name: "Add tag" }).click();
        await expect(page.getByRole("button", { name: `Archive ${tag}` })).toBeVisible();
      }
      await expect(page.getByText("5 active tags").first()).toBeVisible();
    }

    await page.goto(`/organize/interests/groups?event=${eventId}`);
    for (const group of ["Buyer", "Seller", "Sponsor", "Speaker"]) {
      await page.getByLabel("New group").fill(group);
      await page.getByRole("button", { name: "Add group" }).click();
      await expect(page.getByRole("list", { name: "Attendee groups" }).getByText(group, { exact: true })).toBeVisible();
    }
  });

  test("3. the rules grid allows buyer↔seller, buyer↔sponsor, buyer↔speaker, seller↔speaker only", async ({ page }) => {
    await signIn(page, OLIVIA);
    await page.goto(`/organize/interests/groups?event=${eventId}`);
    const pairs: [string, string][] = [["Buyer", "Seller"], ["Buyer", "Sponsor"], ["Buyer", "Speaker"], ["Seller", "Speaker"]];
    const box = (from: string, to: string) => page.getByLabel(`${from} may request meetings with ${to}`).locator("visible=true"); // the grid is rendered twice (phone list + table); only one is visible
    for (const [a, b] of pairs) {
      for (const [from, to] of [[a, b], [b, a]]) {
        await box(from, to).check();
        // Each box saves on its own: wait for the server's answer before the next one.
        await expect(page.getByText(`${from} may now request meetings with ${to}.`)).toBeVisible();
      }
    }
    await page.reload();
    for (const [a, b] of pairs) {
      await expect(box(a, b)).toBeChecked();
      await expect(box(b, a)).toBeChecked();
    }
    // Expected: seller↔seller and sponsor↔sponsor (and the other pairs) stay off.
    for (const [from, to] of [["Seller", "Seller"], ["Sponsor", "Sponsor"], ["Seller", "Sponsor"], ["Sponsor", "Seller"], ["Buyer", "Buyer"], ["Speaker", "Speaker"], ["Sponsor", "Speaker"], ["Speaker", "Sponsor"]]) {
      await expect(box(from, to)).not.toBeChecked();
    }
    const allowed = page.getByText("Allowed now").locator("..");
    await expect(allowed).toContainText("Buyer ↔ Seller");
    await expect(allowed).not.toContainText("Seller ↔ Seller");
  });

  test("4. a window on Dec 10, 09:00–12:00 with 15-minute slots gives 12 slots, and 6 tables", async ({ page }) => {
    await signIn(page, OLIVIA);
    await page.goto(`/organize/schedule?event=${eventId}`);
    await page.getByRole("button", { name: "Add window" }).click();
    await page.getByLabel("Day").selectOption({ index: 0 }); // 10 Dec 2030
    await page.getByLabel("Start", { exact: true }).fill("09:00");
    await page.getByLabel("End", { exact: true }).fill("12:00");
    await page.getByLabel("Slot length (minutes)").fill("15");
    await page.getByRole("button", { name: /^(Add|Save)( window)?$/ }).click();
    await expect(page.getByText("12 slots of 15 min")).toBeVisible();

    for (let n = 1; n <= 6; n++) {
      await page.getByLabel("New location name").fill(`Table ${n}`);
      await page.getByRole("button", { name: "Add location" }).click();
      await expect(page.getByRole("button", { name: `Rename Table ${n}` })).toBeVisible();
    }
    await expect(page.getByText("Active locations").locator("..")).toContainText("6");
  });

  // Needs the NET-05 Stretch (breaks inside a window), which is not merged yet (issue NET-05-5 is open).
  test.skip("5. (NET-05-5 Stretch, not merged) a break 10:30–10:45 leaves 11 slots, none inside the break", async () => {});

  test("6. a CSV of 12 attendees (1 bad email, 1 duplicate) imports 10 invites and queues 10 outbox rows", async ({ page }) => {
    await signIn(page, OLIVIA);
    await page.goto(`/organize/attendees?event=${eventId}`);
    const rows = Array.from({ length: 10 }, (_, i) => `Sample Invitee ${i + 1},invitee${i + 1}.${run}@example.com,Sample Co.`);
    rows.push(`Sample Bad Email,not-an-email,Sample Co.`);
    rows.push(`Sample Invitee 1 Again,invitee1.${run}@example.com,Sample Co.`);
    const csv = ["name,email,company", ...rows].join("\n");
    await page.locator("#invite-file").setInputFiles({ name: "invites.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.getByRole("button", { name: "Check file" }).click();
    await expect(page.getByRole("heading", { name: "Validation report" })).toBeVisible();
    const count = (label: string) => page.getByText(label, { exact: true }).locator("..").getByRole("definition");
    await expect(count("Rows to add")).toHaveText("10");
    await expect(count("Invalid email")).toHaveText("1");
    await expect(count("Duplicate")).toHaveText("1");
    await page.getByRole("button", { name: "Add 10 invites" }).click();

    const list = page.getByRole("table", { name: `Invite list of ${eventName}` });
    await expect(list).toBeVisible();
    await expect(list.getByRole("row").filter({ hasText: run })).toHaveCount(10);
    const queued = queryRows(`select count(*) from networking.outbox where event_id = '${eventId}' and template = 'event.invite' and status = 'queued'`);
    expect(queued[0][0]).toBe("10");
  });

  test("7. Olivia opens the event and copies the join code", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await signIn(page, OLIVIA);
    await page.goto(`/organize/events/${eventId}`);
    await page.getByRole("button", { name: "Open event" }).click();
    await expect(page.getByText("Open", { exact: true }).first()).toBeVisible();
    const code = (await queryRows(`select join_code, status from networking.events where id = '${eventId}'`))[0];
    expect(code[1]).toBe("open");
    await expect(page.getByText(code[0]).first()).toBeVisible();
    await page.getByRole("button", { name: /Copy .*code/i }).first().click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code[0]);
  });

  test("8. Paolo (staff) can view the event and the invite list but cannot change status or roles", async ({ page }) => {
    await signIn(page, PAOLO);
    await page.goto(`/organize/events/${eventId}`);
    await expect(page.getByRole("heading", { name: eventName })).toBeVisible();
    await expect(page.getByRole("button", { name: /Close event|Open event/ })).toHaveCount(0);

    await page.goto(`/organize/attendees?event=${eventId}`);
    await expect(page.getByRole("table", { name: `Invite list of ${eventName}` })).toBeVisible();

    // Roles: adding or changing organizers is for owners and admins.
    await page.goto(`/organize/events/organizers?event=${eventId}`);
    await expect(page.getByRole("button", { name: /Add organizer/ })).toHaveCount(0);
  });

  test("8b. Paolo (staff) cannot change the group rules", async ({ page }) => {
    // Bug thinkbit/event-networking#90 (fixed): rules and groups are owner/admin setup; staff see the grid read-only.
    await signIn(page, PAOLO);
    await page.goto(`/organize/interests/groups?event=${eventId}`);
    // The grid is rendered twice (phone list + table); only one is visible.
    const rule = () => page.getByLabel("Buyer may request meetings with Seller").locator("visible=true");
    await expect(rule()).toBeChecked();
    await expect(rule()).toBeDisabled();
    await expect(page.getByRole("button", { name: "Add group" })).toHaveCount(0);
    await rule().uncheck({ timeout: 2000 }).catch(() => {}); // disabled for staff: the click must not save anything
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(rule()).toBeChecked();
  });
});
