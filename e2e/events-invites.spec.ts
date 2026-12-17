import { expect, test, type Page } from "@playwright/test";

/**
 * NET-01-3: an organizer signs in, creates an event, opens it, imports a 3-row CSV and sees the
 * 3 invited attendees.
 *
 * Needs the local stack with supabase/seed.sql (fake data only). organizer01@example.com owns the
 * seed organization. The sign-in code arrives in Mailpit (local Supabase never sends real email).
 * Each run uses a fresh event name and fresh invite emails, so re-runs never collide.
 */
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";
const EMAIL = "organizer01@example.com";

async function latestCode(page: Page, since: number): Promise<string> {
  let code = "";
  await expect
    .poll(
      async () => {
        const list = await page.request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${EMAIL}` } });
        const messages = ((await list.json()) as { messages?: { ID: string; Created: string }[] }).messages ?? [];
        const fresh = messages.filter((m) => new Date(m.Created).getTime() >= since - 5_000);
        if (fresh.length === 0) return "";
        const detail = await page.request.get(`${MAILPIT}/api/v1/message/${fresh[0].ID}`);
        const body = ((await detail.json()) as { Text?: string }).Text ?? "";
        code = body.match(/\b(\d{6})\b/)?.[1] ?? "";
        return code;
      },
      { message: "sign-in code email in Mailpit", timeout: 30_000 },
    )
    .not.toBe("");
  return code;
}

async function signIn(page: Page) {
  const startedAt = Date.now();
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByRole("button", { name: "Email me a sign-in code" }).click();
  await expect(page.getByLabel("Sign-in code")).toBeVisible();
  await page.getByLabel("Sign-in code").fill(await latestCode(page, startedAt));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Sign-in code")).toBeHidden();
}

test("create an event, import a 3-row CSV and see 3 invited attendees", async ({ page }, testInfo) => {
  const run = `${Date.now().toString(36)}${testInfo.project.name.replace(/\W/g, "")}`;
  const eventName = `Sample Launch ${run}`;
  const invitees = [1, 2, 3].map((n) => ({
    name: `Sample Invitee ${n} ${run}`,
    email: `invitee${n}.${run}@example.com`,
  }));

  await signIn(page);

  // Create the event.
  await page.goto("/organize/events/new");
  await page.getByLabel("Event name").fill(eventName);
  await page.getByLabel("Start date").fill("2027-05-10");
  await page.getByLabel("End date").fill("2027-05-11");
  await page.getByRole("button", { name: "Create event" }).click();

  // Open it: the action lands on the event page.
  await expect(page).toHaveURL(/\/organize\/events\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { name: eventName })).toBeVisible();
  await page.getByRole("link", { name: "Manage invites" }).click();
  await expect(page).toHaveURL(/\/organize\/attendees\?event=/);

  // Import a 3-row CSV.
  const csv = ["name,email,company", ...invitees.map((i) => `${i.name},${i.email},Sample Co.`)].join("\n");
  await page.locator("#invite-file").setInputFiles({ name: "invites.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByRole("heading", { name: "Validation report" })).toBeVisible();
  await expect(page.getByText("Rows to add").locator("..").getByRole("definition")).toHaveText("3");
  await page.getByRole("button", { name: "Add 3 invites" }).click();

  // The list shows exactly these 3, all invited.
  const list = page.getByRole("table", { name: `Invite list of ${eventName}` });
  await expect(list).toBeVisible();
  await expect(list.getByRole("row").filter({ hasText: run })).toHaveCount(3);
  for (const invitee of invitees) {
    const row = list.getByRole("row").filter({ hasText: invitee.email });
    await expect(row).toContainText(invitee.name);
    await expect(row).toContainText("Invited");
  }
  await expect(page.getByText("3 people")).toBeVisible();
});
