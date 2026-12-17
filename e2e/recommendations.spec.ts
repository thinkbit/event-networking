import { expect, test, type Page } from "@playwright/test";

import { signIn } from "./helpers";

/**
 * NET-04-3: the main matchmaking flow. A seed buyer ("Sample Attendee 01") signs in, sees a seller
 * ("Sample Attendee 02") recommended with the reason in plain words, saves them and finds them in
 * the Saved list with a Request meeting button, then unsaves them so the seed stays as it was.
 *
 * Needs the local stack with supabase/seed.sql (fake data only): 01 is a buyer who looks for
 * Payments, 02 is a seller who offers Payments, and the event is open. The sign-in code arrives in
 * Mailpit (local Supabase never sends real email).
 */
const BUYER_EMAIL = "attendee01@example.ph";
const SELLER = "Sample Attendee 02";

const card = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(name) }) });

/** Removes a save left behind by an earlier run, so the test always starts from the seed state. */
async function unsaveIfSaved(page: Page, name: string) {
  await page.goto("/recommendations/saved");
  await expect(page.getByRole("heading", { name: "Saved people" })).toBeVisible();
  const unsave = page.getByRole("button", { name: `Unsave ${name}` });
  if (await unsave.isVisible()) {
    await unsave.click();
    await expect(card(page, name)).toHaveCount(0);
  }
}

test("a buyer sees a seller recommended with the reason, saves them and finds them in Saved", async ({ page }) => {
  await signIn(page, BUYER_EMAIL);
  await unsaveIfSaved(page, SELLER);

  try {
    // Recommended for you: the seller is there, with why.
    await page.goto("/recommendations");
    await expect(page.getByRole("heading", { name: "Recommended for you" })).toBeVisible();
    const sellerCard = card(page, SELLER);
    await expect(sellerCard).toBeVisible();
    await expect(sellerCard.getByText("Offers Payments, which you look for")).toBeVisible();

    // People who must not appear: another buyer (buyer to buyer may not meet), the hidden attendee,
    // and the person this buyer already saved or skipped in the seed.
    for (const name of ["Sample Attendee 03", "Sample Attendee 09", "Sample Attendee 08", "Sample Attendee 04"]) {
      await expect(card(page, name)).toHaveCount(0);
    }

    // Save: the card leaves the recommendations.
    await sellerCard.getByRole("button", { name: `Save ${SELLER}` }).click();
    await expect(page.getByText("Saved. Find them in your saved list.")).toBeVisible();
    await expect(card(page, SELLER)).toHaveCount(0);

    // Saved: the seller is there with the reason and a Request meeting button.
    await page.getByRole("link", { name: "Saved" }).click();
    await expect(page).toHaveURL(/\/recommendations\/saved$/);
    await expect(page.getByRole("heading", { name: "Saved people" })).toBeVisible();
    const saved = card(page, SELLER);
    await expect(saved).toBeVisible();
    await expect(saved.getByText("Offers Payments, which you look for")).toBeVisible();
    await expect(saved.getByRole("link", { name: `Request meeting with ${SELLER}` })).toBeVisible();

    // Unsave: gone from Saved and back in the recommendations.
    await saved.getByRole("button", { name: `Unsave ${SELLER}` }).click();
    await expect(card(page, SELLER)).toHaveCount(0);
    await page.goto("/recommendations");
    await expect(card(page, SELLER)).toBeVisible();
  } finally {
    await unsaveIfSaved(page, SELLER);
  }
});
