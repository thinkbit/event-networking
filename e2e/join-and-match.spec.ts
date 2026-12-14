import { expect, test, type Page } from "@playwright/test";

import { signIn } from "./helpers";

/**
 * Journey 2 (JOURNEYS.md): an attendee joins on a phone and gets matches. Modules: NET-02, NET-03, NET-04.
 *
 * Cast, mapped onto the seed (supabase/seed.sql):
 *   Bea = attendee11@example.ph, an invited buyer who has not joined yet (375 px phone)
 *   Sam = attendee02@example.ph, a joined seller (the seed has him offering Payments, so the journey first
 *         lets him add "Cloud hosting" to what he offers, as a seller would)
 *   Not invited = a fresh address that is not on the invite list
 * Run on a freshly reset database: Bea can only join once.
 */
const JOIN_CODE = "EXPO2026";
const BEA = "attendee11@example.ph";
const SAM = "attendee02@example.ph";
const SAM_NAME = "Sample Attendee 02";

// A valid 1x1 PNG (fake photo).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const section = (page: Page, kind: "interest" | "offer" | "seek") => page.locator(`section[aria-labelledby="tag-kind-${kind}"]`);
const completeness = async (page: Page) => {
  const text = (await page.getByRole("progressbar", { name: "Profile completeness" }).getAttribute("aria-valuetext")) ?? "";
  return Number(text.match(/(\d+) percent/)?.[1]);
};
const card = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(name) }) });

test.describe.configure({ mode: "serial" });

test.describe("Journey 2: attendee joins on a phone and gets matches", () => {
  test.use({ viewport: { width: 375, height: 800 } });

  let before = 0;

  test("0. (setup) Sam, a seller, says he offers Cloud hosting", async ({ page }) => {
    await signIn(page, SAM);
    await page.goto("/profile");
    await section(page, "offer").getByRole("button", { name: "Cloud hosting" }).click();
    await page.getByRole("button", { name: "Save tags" }).click();
    await expect(page.getByText(/saved/i).first()).toBeVisible();
    await expect(section(page, "offer").getByRole("button", { name: "Cloud hosting" })).toHaveAttribute("aria-pressed", "true");
  });

  test("1. Bea signs in with her invited email, enters EXPO2026 and lands on her profile with a low completeness score", async ({ page }) => {
    await signIn(page, BEA);
    await page.goto("/");
    await page.getByLabel("Join code").fill(JOIN_CODE);
    await page.getByRole("button", { name: "Join event" }).click();
    await expect(page).toHaveURL(/\/profile/);
    await expect(page.getByRole("heading", { name: "My profile", exact: true })).toBeVisible();
    before = await completeness(page);
    expect(before).toBeLessThan(60);
  });

  test("2. title, company, bio and a photo raise the meter, which names what is still missing", async ({ page }) => {
    await signIn(page, BEA);
    await page.goto("/profile");
    before = await completeness(page);
    await expect(page.getByText("Still missing:")).toBeVisible();

    await page.getByLabel("Job title").fill("Procurement Lead");
    await page.getByLabel("Company").fill("Sample Agency");
    await page.getByLabel("Short bio").fill("Sample buyer looking for hosting and payment partners for our sample projects.");
    await page.getByRole("button", { name: /Save profile/i }).click();
    await expect(page.getByText("Profile saved.")).toBeVisible();

    await page.locator("#photo-file").setInputFiles({ name: "bea.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "Upload photo" }).click();
    await expect(page.getByText("Photo updated.")).toBeVisible();

    await page.reload();
    expect(await completeness(page)).toBeGreaterThan(before);
  });

  test("3. she picks interests (Fintech, AI) and looks for Cloud hosting", async ({ page }) => {
    await signIn(page, BEA);
    await page.goto("/profile");
    await section(page, "interest").getByRole("button", { name: "Fintech" }).click();
    await section(page, "interest").getByRole("button", { name: "AI" }).click();
    await section(page, "seek").getByRole("button", { name: "Cloud hosting" }).click();
    await page.getByRole("button", { name: "Save tags" }).click();
    await expect(page.getByText(/saved/i).first()).toBeVisible();
    await page.reload();
    await expect(section(page, "seek").getByRole("button", { name: "Cloud hosting" })).toHaveAttribute("aria-pressed", "true");
    await expect(section(page, "interest").getByRole("button", { name: "Fintech" })).toHaveAttribute("aria-pressed", "true");
  });

  test("4. /recommendations puts Sam near the top with the reason, and shows no other buyer", async ({ page }) => {
    await signIn(page, BEA);
    await page.goto("/recommendations");
    await expect(page.getByRole("heading", { name: "Recommended for you" })).toBeVisible();
    const sam = card(page, SAM_NAME);
    await expect(sam).toBeVisible();
    await expect(sam.getByText("Offers Cloud hosting, which you look for")).toBeVisible();
    // Near the top: among the first three people.
    const names = await page.getByRole("listitem").filter({ has: page.getByRole("link", { name: /Sample Attendee/ }) }).getByRole("link", { name: /Sample Attendee \d+/ }).allTextContents();
    expect(names.findIndex((n) => n.includes(SAM_NAME)), `order: ${names.join(", ")}`).toBeLessThan(3);
    // Buyers (01, 03, 06, 09) may not meet buyers.
    for (const buyer of ["01", "03", "06", "09"]) {
      await expect(card(page, `Sample Attendee ${buyer}`)).toHaveCount(0);
    }
  });

  test("5. she saves Sam and skips another person: Sam is in Saved, the skipped person is gone", async ({ page }) => {
    await signIn(page, BEA);
    await page.goto("/recommendations");
    await card(page, SAM_NAME).getByRole("button", { name: `Save ${SAM_NAME}` }).click();
    await expect(page.getByText("Saved. Find them in your saved list.")).toBeVisible();

    // Skip the first person left in the list.
    const first = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Skip / }) }).first();
    const skippedName = ((await first.getByRole("link", { name: /Sample Attendee \d+/ }).first().textContent()) ?? "").trim();
    expect(skippedName).toMatch(/Sample Attendee/);
    await first.getByRole("button", { name: /^Skip / }).click();
    await expect(card(page, skippedName)).toHaveCount(0);
    await page.reload();
    await expect(card(page, skippedName)).toHaveCount(0);

    await page.goto("/recommendations/saved");
    await expect(page.getByRole("heading", { name: "Saved people" })).toBeVisible();
    await expect(card(page, SAM_NAME)).toBeVisible();
    await expect(card(page, skippedName)).toHaveCount(0);
  });

  test("6. someone who is not on the invite list tries EXPO2026 and sees the invite-only message", async ({ page }) => {
    const stranger = `uninvited.${Date.now().toString(36)}@example.com`;
    await signIn(page, stranger);
    await page.goto("/");
    await page.getByLabel("Join code").fill(JOIN_CODE);
    await page.getByRole("button", { name: "Join event" }).click();
    await expect(page.getByText("This event is invite-only. Use the email address your invite was sent to.")).toBeVisible();
    await page.goto("/profile");
    await expect(page.getByText("Join an event to build your profile")).toBeVisible();
  });
});
