import { expect, test, type Page } from "@playwright/test";

import { signIn, switchUser } from "./helpers";
import { expectNoSeriousViolations } from "./support/axe";

/**
 * NET-04-5: organizer controls for matchmaking at 375 px (project "mobile-375") and 1440 px
 * ("desktop-1440"): weights, pins with a Featured label, the preview, owner vs staff, and axe on the
 * settings page and the preview (critical and serious issues fail).
 *
 * Needs the local stack with supabase/seed.sql (fake data only): organizer01 is the owner and
 * organizer02 is staff of the sample organization, attendee06 is a buyer who shares nothing with the
 * sponsor "Sample Attendee 10". Every test puts the weights and pins back as the seed has them.
 */
const OWNER = "organizer01@example.com";
const STAFF = "organizer02@example.com";
const BUYER = "attendee06@example.ph";
const EVENT = "e0000000-0000-4000-8000-000000000001";
const SPONSOR = "Sample Attendee 10";
const BUYER_NAME = "Sample Attendee 06";

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

async function expectTall(page: Page, name: string | RegExp) {
  const box = await page.getByRole("button", { name }).first().boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(isMobile(page) ? 44 : 36);
}

/** Opens a person's preview from the search list. */
async function openPreview(page: Page, name: string) {
  await page.goto(`/organize/matchmaking/preview?event=${EVENT}`);
  await page.getByLabel("Search attendees by name").fill(name);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("link", { name: new RegExp(name) }).first().click();
  await expect(page.getByRole("heading", { name: `Recommended for ${name}` })).toBeVisible();
}

async function removePinIfPresent(page: Page) {
  await page.goto(`/organize/matchmaking?event=${EVENT}`);
  const unpin = page.getByRole("button", { name: `Unpin ${SPONSOR} from Buyer` });
  if (await unpin.isVisible()) {
    await unpin.click();
    await expect(unpin).toBeHidden();
  }
}

test("an owner sets weights, pins a sponsor to the buyers and previews a buyer; axe is clean", async ({ page }, info) => {
  await signIn(page, OWNER);
  await removePinIfPresent(page);

  try {
    // Settings page: three labelled weights, defaults, axe.
    await page.goto(`/organize/matchmaking?event=${EVENT}`);
    await expect(page.getByRole("heading", { name: "Matchmaking", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Shared interests")).toHaveValue("2");
    await expect(page.getByLabel("Offer meets seek")).toHaveValue("4");
    await expect(page.getByLabel("Group pair")).toHaveValue("1");
    await settle(page);
    await expectNoSeriousViolations(page, "matchmaking settings", info);
    await expectTall(page, "Save weights");

    // A weight outside 0 to 5 is refused in words, nothing is saved.
    await page.getByLabel("Shared interests").fill("6");
    await page.getByRole("button", { name: "Save weights" }).click();
    await expect(page.getByText("Enter a whole number from 0 to 5.")).toBeVisible();

    // Save new weights, reload: they are kept.
    await page.getByLabel("Shared interests").fill("5");
    await page.getByLabel("Offer meets seek").fill("1");
    await page.getByLabel("Group pair").fill("0");
    await page.getByRole("button", { name: "Save weights" }).click();
    await expect(page.getByText("Weights saved. Recommendations use them from now on.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Shared interests")).toHaveValue("5");
    await expect(page.getByLabel("Offer meets seek")).toHaveValue("1");
    await expect(page.getByLabel("Group pair")).toHaveValue("0");

    // Pin the sponsor to the buyers.
    await page.getByLabel("Person to feature").selectOption({ label: `${SPONSOR} (Sponsor)` });
    await page.getByLabel("Recommend to everyone in").selectOption({ label: "Buyer" });
    await page.getByRole("button", { name: "Pin", exact: true }).click();
    await expect(page.getByRole("list", { name: "Pinned people" })).toContainText("is featured to everyone in");

    // Preview a buyer: the sponsor is at the top with a Featured label, with a score and reasons.
    await openPreview(page, BUYER_NAME);
    await settle(page);
    await expectNoSeriousViolations(page, "recommendations preview", info);
    const first = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(SPONSOR) }) }).first();
    await expect(first.getByText("Featured")).toBeVisible();
    await expect(page.getByText("Score ").first()).toBeVisible();
    // The preview changes nothing: no Save or Skip buttons.
    await expect(page.getByRole("button", { name: /^(Save|Skip) / })).toHaveCount(0);
  } finally {
    // Back to the seed: default weights and no pin.
    await page.goto(`/organize/matchmaking?event=${EVENT}`);
    await page.getByRole("button", { name: "Reset to defaults" }).click();
    await expect(page.getByText("Weights saved. Recommendations use them from now on.")).toBeVisible();
    await removePinIfPresent(page);
  }
});

test("the attendee sees the pinned person first with a Featured label", async ({ page }) => {
  await signIn(page, OWNER);
  await removePinIfPresent(page);
  await page.goto(`/organize/matchmaking?event=${EVENT}`);
  try {
    await page.getByLabel("Person to feature").selectOption({ label: `${SPONSOR} (Sponsor)` });
    await page.getByLabel("Recommend to everyone in").selectOption({ label: "Buyer" });
    await page.getByRole("button", { name: "Pin", exact: true }).click();
    await expect(page.getByRole("list", { name: "Pinned people" })).toBeVisible();

    await switchUser(page, BUYER);
    await page.goto("/recommendations");
    const cards = page.getByRole("list").filter({ has: page.getByRole("button", { name: /^Save / }) }).first().getByRole("listitem");
    await expect(cards.first()).toContainText(SPONSOR);
    await expect(cards.first().getByText("Featured")).toBeVisible();
  } finally {
    await switchUser(page, OWNER);
    await removePinIfPresent(page);
  }
});

test("staff can preview but not change weights or pins", async ({ page }, info) => {
  await signIn(page, STAFF);
  await page.goto(`/organize/matchmaking?event=${EVENT}`);
  await expect(page.getByRole("heading", { name: "Matchmaking", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Shared interests")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save weights" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pin", exact: true })).toHaveCount(0);
  await expect(page.getByText("Only owners and admins can change the weights")).toBeVisible();
  await settle(page);
  await expectNoSeriousViolations(page, "matchmaking settings (staff)", info);

  await openPreview(page, BUYER_NAME);
  await expect(page.getByRole("list").first()).toBeVisible();
});

test("an attendee cannot open the organizer pages", async ({ page }) => {
  await signIn(page, BUYER);
  for (const path of ["/organize/matchmaking", "/organize/matchmaking/preview"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/forbidden/);
  }
});

test("keyboard: the weights form can be completed without a mouse", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto(`/organize/matchmaking?event=${EVENT}`);
  await page.getByLabel("Shared interests").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Offer meets seek")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Group pair")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Save weights" })).toBeFocused();
});
