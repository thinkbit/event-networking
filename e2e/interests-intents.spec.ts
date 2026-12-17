import { expect, test, type Locator, type Page } from "@playwright/test";

import { openPerson, signIn } from "./helpers";

/**
 * NET-03-3: the two things this module promises an attendee, end to end.
 *
 *  1. An attendee picks interests and offers on /profile, saves, and sees them on the profile page
 *     (and cannot offer what they look for).
 *  2. A seller cannot request a meeting with another seller: the profile has no Request meeting
 *     button, and the request page opened by hand says the person is not available. A seller can
 *     still ask a speaker, so the rules (not a broken page) are why.
 *
 * Needs the local stack with supabase/seed.sql (fake data only, see README "Local development").
 * The sign-in codes arrive in Mailpit. Seed: Sample Attendee 10 (sponsor, joined, interest
 * E-commerce, offers Cloud hosting) picks tags; Sample Attendees 02 and 04 are both sellers and 07
 * is a speaker (seller <-> speaker is allowed, seller <-> seller has no rule).
 * The first test puts the tags back as the seed has them, so it can run again.
 */
const PICKER_EMAIL = "attendee10@example.ph";
const SELLER_EMAIL = "attendee02@example.ph";
const OTHER_SELLER = "Sample Attendee 04";
const SPEAKER = "Sample Attendee 07";

// Tags the test picks; Sample Attendee 10 has none of them in the seed.
const INTERESTS = ["AI", "Fintech"];
const OFFERS = ["Payments"];

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** Each tag button is named with its kind ("Payments, offer"), so screen readers announce it (NET-03-4). */
const NOUN = { Interests: "interest", "I offer": "offer", "I'm looking for": "looking for" } as const;
const tagButton = (section: Locator, tag: string, kind: keyof typeof NOUN) =>
  section.getByRole("button", { name: `${tag}, ${NOUN[kind]}`, exact: true });

/** Puts a tag in the wanted state (the picker toggles on click and shows the state in aria-pressed). */
async function setTag(section: Locator, kind: keyof typeof NOUN, name: string, picked: boolean) {
  const button = tagButton(section, name, kind);
  await expect(button).toBeVisible();
  if ((await button.getAttribute("aria-pressed")) !== String(picked)) await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(picked));
}

async function saveTags(page: Page) {
  const save = page.getByRole("button", { name: "Save tags" });
  if (await save.isEnabled()) {
    await save.click();
    await expect(page.getByText("Your tags are saved.").first()).toBeVisible();
  }
  // Saved: nothing left to save.
  await expect(save).toBeDisabled();
}

async function setTags(page: Page, picked: boolean) {
  for (const name of INTERESTS) await setTag(region(page, "Interests"), "Interests", name, picked);
  for (const name of OFFERS) await setTag(region(page, "I offer"), "I offer", name, picked);
  await saveTags(page);
}

test("an attendee picks interests and offers and sees them on the profile page", async ({ page }) => {
  await signIn(page, PICKER_EMAIL);
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "My profile", exact: true })).toBeVisible();

  // Start from a clean slate (an earlier failed run may have left the tags behind).
  await setTags(page, false);

  // Pick two interests and one offer, then save.
  await setTags(page, true);

  // The offer/seek rule shows up in the picker: what you offer cannot also be what you look for.
  const seeking = region(page, "I'm looking for");
  const blockedPayments = seeking.getByRole("button", { name: /^Payments, looking for/ });
  await blockedPayments.click();
  await expect(seeking.getByText(/offer or something you look for, not both/)).toBeVisible();
  await expect(blockedPayments).toHaveAttribute("aria-pressed", "false");

  // They are on the profile page after a reload: the server has them, not just the screen.
  await page.reload();
  const chips = page.locator("dl").filter({ hasText: "Interests:" });
  await expect(chips).toBeVisible();
  for (const name of INTERESTS) await expect(chips.getByText(name, { exact: true })).toBeVisible();
  const offers = page.locator("dl").filter({ hasText: "Offers:" });
  for (const name of OFFERS) await expect(offers.getByText(name, { exact: true })).toBeVisible();
  // The seed tags are still there next to the new ones, and nothing was added to "looking for".
  await expect(chips.getByText("E-commerce", { exact: true })).toBeVisible();
  await expect(offers.getByText("Cloud hosting", { exact: true })).toBeVisible();
  await expect(page.locator("dl").filter({ hasText: "Looking for:" })).toHaveCount(0);

  // The picker agrees with the chips.
  for (const name of INTERESTS) {
    await expect(tagButton(region(page, "Interests"), name, "Interests")).toHaveAttribute("aria-pressed", "true");
  }
  await expect(tagButton(region(page, "I offer"), "Payments", "I offer")).toHaveAttribute("aria-pressed", "true");

  // Put the tags back as the seed has them.
  await setTags(page, false);
  await page.reload();
  await expect(page.getByText("Fintech", { exact: true }).first()).toBeVisible(); // still in the picker...
  const after = page.locator("dl").filter({ hasText: "Interests:" });
  await expect(after.getByText("Fintech", { exact: true })).toHaveCount(0); // ...but not on the profile
  await expect(after.getByText("E-commerce", { exact: true })).toBeVisible();
});

test("a seller cannot request a meeting with another seller", async ({ page }) => {
  await signIn(page, SELLER_EMAIL);

  // Seller -> seller: the profile offers no Request meeting button and says why.
  await openPerson(page, OTHER_SELLER);
  const profileUrl = page.url();
  await expect(page.getByRole("link", { name: "Request meeting" })).toHaveCount(0);
  await expect(page.getByText("Meeting requests with this person are not available right now.")).toBeVisible();
  await expect(page.getByText(/group rules/)).toBeVisible();

  // Opening the request page by hand does not get around it: the dialog says "Not available" and
  // offers no times and no send button. (The database refuses it with NW003 as well: see
  // supabase/tests/group_rules.test.sql and interests_intents_security.test.sql.)
  const otherId = profileUrl.match(/\/directory\/([0-9a-f-]{36})/)?.[1];
  expect(otherId).toBeTruthy();
  await page.goto(`/requests?to=${otherId}`);
  await expect(page.getByRole("heading", { name: "Not available" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Send request|Request meeting)/ })).toHaveCount(0);

  // Seller -> speaker is allowed by the same rules: the button is there, so the page above is the rule at work.
  await openPerson(page, SPEAKER);
  await expect(page.getByRole("link", { name: "Request meeting" })).toBeVisible();
});
