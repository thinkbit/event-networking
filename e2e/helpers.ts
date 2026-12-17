import { expect, type Page } from "@playwright/test";

/** Local Supabase never sends real email: the sign-in code is read from Mailpit. */
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";
export const SEED_EMAIL = "attendee11@example.ph";

async function latestCode(page: Page, email: string, since: number): Promise<string> {
  let code = "";
  await expect
    .poll(
      async () => {
        const list = await page.request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${email}` } });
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

/** Signs in with the email code (the seed user "Sample Attendee 11" unless another address is given). */
export async function signIn(page: Page, email = SEED_EMAIL) {
  const startedAt = Date.now();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in code" }).click();
  await expect(page.getByLabel("Sign-in code")).toBeVisible();
  await page.getByLabel("Sign-in code").fill(await latestCode(page, email, startedAt));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Sign-in code")).toBeHidden();
}

/** Signs out by dropping the session cookies, then signs in as another seed user. */
export async function switchUser(page: Page, email: string) {
  await page.context().clearCookies();
  await signIn(page, email);
}

/** Opens a person's profile from the directory by searching for their (fake) name. */
export async function openPerson(page: Page, name: string) {
  await page.goto("/directory");
  await page.getByLabel("Search by name, company or title").locator("visible=true").fill(name);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("link", { name: new RegExp(name) }).first().click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}
