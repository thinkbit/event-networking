import { expect, type Page } from "@playwright/test";

/**
 * Signs a seed user in with the email code that local Supabase "sends" to Mailpit (no real email is
 * ever sent). Used by the organizer end-to-end tests; the seed accounts are fake (@example.com).
 */
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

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
      { message: `sign-in code email for ${email} in Mailpit`, timeout: 30_000 },
    )
    .not.toBe("");
  return code;
}

export async function signInWithEmailCode(page: Page, email: string): Promise<void> {
  const startedAt = Date.now();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in code" }).click();
  await expect(page.getByLabel("Sign-in code")).toBeVisible();
  await page.getByLabel("Sign-in code").fill(await latestCode(page, email, startedAt));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Sign-in code")).toBeHidden();
}
