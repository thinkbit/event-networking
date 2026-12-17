import { expect, test, type Page } from "@playwright/test";

import { expectNoSeriousViolations } from "./support/axe";
import { signInWithEmailCode } from "./support/sign-in";

/**
 * NET-03-4: the polish pass of Interests & intents, at 375 px and 1440 px (the two Playwright
 * projects).
 *  - axe finds no critical or serious issue on the tag editor, the group rules grid and the tag picker;
 *  - the page never scrolls sideways, and on a phone the rules grid is a stack of tick rows
 *    (no scrolling inside it at all);
 *  - the tag picker works by keyboard and every tag is announced with its kind;
 *  - interest, offer and looking for differ by words and icons, not colour alone.
 *
 * Needs the local stack with supabase/seed.sql (fake data only, see README "Local development").
 * Like the other a11y specs, AXE_CORE_PATH or the axe-core copy of eslint-plugin-jsx-a11y is used.
 * Sample Attendee 03 (buyer, joined) has interest Agritech and looks for Logistics and Cloud hosting;
 * organizer01 owns the sample organization. The rule test ticks one box and unticks it again.
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const ATTENDEE_EMAIL = "attendee03@example.ph";
const ORGANIZER_EMAIL = "organizer01@example.com";

async function signInAs(page: Page, email: string) {
  await page.context().clearCookies();
  await signInWithEmailCode(page, email);
}

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

async function openPicker(page: Page) {
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "My profile", exact: true })).toBeVisible();
  await expect(region(page, "Interests")).toBeVisible();
}

test("axe: the tag picker has no critical or serious issues, also with a message showing", async ({ page }, info) => {
  await signInAs(page, ATTENDEE_EMAIL);
  await openPicker(page);
  await expectNoSeriousViolations(page, "tag picker", info);

  // With the "not both" message open and unsaved changes.
  await region(page, "I offer").getByRole("button", { name: /^Logistics, offer/ }).click();
  await expect(region(page, "I offer").getByText(/not both/)).toBeVisible();
  await region(page, "Interests").getByRole("button", { name: "Fintech, interest", exact: true }).click();
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();
  // The tag and the Save button fade to their new colours (transition-colors). Let every fade finish
  // so axe measures the final colours, not a half-way frame (white text on a still-light background).
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await expectNoSeriousViolations(page, "tag picker with a message and unsaved changes", info);
});

test("axe: the tag editor and the group rules grid have no critical or serious issues", async ({ page }, info) => {
  await signInAs(page, ORGANIZER_EMAIL);

  await page.goto(`/organize/interests?event=${EVENT}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Rename Fintech" })).toBeVisible();
  await expectNoSeriousViolations(page, "tag editor", info);

  // The rename field open.
  await page.getByRole("button", { name: "Rename Fintech" }).click();
  await expect(page.getByLabel("Tag name for Fintech")).toBeVisible();
  await expectNoSeriousViolations(page, "tag editor, renaming a tag", info);

  await page.goto(`/organize/interests/groups?event=${EVENT}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: "Buyer may request meetings with Seller" })).toBeVisible();
  await expectNoSeriousViolations(page, "group rules grid", info);
});

test("layout: the picker and the rules grid fit the screen without sideways scrolling", async ({ page }, info) => {
  const narrow = info.project.name.startsWith("mobile");

  await signInAs(page, ATTENDEE_EMAIL);
  await openPicker(page);
  expect(await noSidewaysScroll(page), "profile with the tag picker").toBe(true);
  // Every tag button is a comfortable target on a phone (44 px) and still reachable on a desktop (36 px).
  const buttons = region(page, "Interests").getByRole("button");
  const count = await buttons.count();
  expect(count).toBeGreaterThan(3);
  for (let i = 0; i < count; i += 1) {
    const box = await buttons.nth(i).boundingBox();
    expect(box?.height ?? 0, `tag button ${i}`).toBeGreaterThanOrEqual(narrow ? 44 : 36);
    expect((box?.x ?? 0) + (box?.width ?? 0), `tag button ${i} stays inside the screen`).toBeLessThanOrEqual(
      page.viewportSize()!.width,
    );
  }

  await signInAs(page, ORGANIZER_EMAIL);
  for (const url of [`/organize/interests?event=${EVENT}`, `/organize/interests/groups?event=${EVENT}`]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    expect(await noSidewaysScroll(page), url).toBe(true);
  }

  // The grid: a table on a wide screen, a stack of tick rows on a phone. Either way every box is there.
  const boxes = page.getByRole("checkbox", { name: /may request meetings with/ });
  expect(await boxes.count()).toBe(16); // 4 groups x 4 groups, only the visible layout is in the tree
  if (narrow) {
    await expect(page.getByRole("table", { name: "Which group may request meetings with which" })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Buyer may request meetings with" })).toBeVisible();
    const row = page.getByRole("checkbox", { name: "Buyer may request meetings with Seller" }).locator("xpath=ancestor::label");
    expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  } else {
    await expect(page.getByRole("table", { name: "Which group may request meetings with which" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Buyer may request meetings with" })).toHaveCount(0);
  }
});

test("keyboard: tags are picked with Space and Enter, and every tag is announced with its kind", async ({ page }) => {
  await signInAs(page, ATTENDEE_EMAIL);
  await openPicker(page);

  // Each kind has its own name for the same tag.
  for (const [section, noun] of [["Interests", "interest"], ["I offer", "offer"], ["I'm looking for", "looking for"]] as const) {
    await expect(region(page, section).getByRole("button", { name: `Fintech, ${noun}`, exact: true })).toBeVisible();
  }

  const fintech = region(page, "Interests").getByRole("button", { name: "Fintech, interest", exact: true });
  await fintech.focus();
  await expect(fintech).toBeFocused();
  await expect(fintech).toHaveAttribute("aria-pressed", "false");

  // Space picks, and a live region says what happened and how many are left.
  await page.keyboard.press("Space");
  await expect(fintech).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status").filter({ hasText: "Fintech added to your interests. 2 of 10 picked." })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Save tags" })).toBeEnabled();

  // Enter takes it back.
  await page.keyboard.press("Enter");
  await expect(fintech).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("status").filter({ hasText: "Fintech removed from your interests. 1 of 10 picked." })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Save tags" })).toBeDisabled();

  // Tab goes on to the next tag, and the focus ring is visible there.
  await page.keyboard.press("Tab");
  const next = page.locator(":focus");
  await expect(next).toHaveAttribute("aria-pressed", /true|false/);
  expect(await next.evaluate((el) => getComputedStyle(el).boxShadow !== "none" || getComputedStyle(el).outlineStyle !== "none")).toBe(true);

  // A tag that cannot be picked says why to a screen reader.
  const blocked = region(page, "I offer").getByRole("button", { name: /^Logistics, offer \(already in I'm looking for\)$/ });
  await expect(blocked).toBeVisible();
  await blocked.focus();
  await page.keyboard.press("Space");
  await expect(region(page, "I offer").getByRole("status").filter({ hasText: /offer or something you look for, not both/ })).toHaveCount(1);
  await expect(blocked).toHaveAttribute("aria-pressed", "false");
});

test("not by colour alone: interest, offer and looking for have their own words and icons", async ({ page }) => {
  await signInAs(page, ATTENDEE_EMAIL);
  await openPicker(page);

  const iconOf = (name: string) => region(page, name).locator("h3 svg").first().evaluate((svg) => svg.innerHTML);
  const icons = [await iconOf("Interests"), await iconOf("I offer"), await iconOf("I'm looking for")];
  expect(new Set(icons).size, "three different icons on the three headings").toBe(3);

  // The same on a person's card: the row label carries the words and the icon.
  const chips = page.locator("dl").filter({ hasText: "Interests:" });
  await expect(chips).toBeVisible();
  await expect(chips.getByText("Looking for:")).toBeVisible();
  const rowIcons = await chips.locator("dt svg").evaluateAll((svgs) => svgs.map((svg) => svg.innerHTML));
  expect(new Set(rowIcons).size).toBe(rowIcons.length);
});

test("keyboard: a group rule is ticked and unticked with Space, and says so", async ({ page }) => {
  await signInAs(page, ORGANIZER_EMAIL);
  await page.goto(`/organize/interests/groups?event=${EVENT}`);

  // Sponsor -> Seller has no rule in the seed.
  const box = page.getByRole("checkbox", { name: "Sponsor may request meetings with Seller" });
  await box.focus();
  await expect(box).toBeFocused();
  await expect(box).not.toBeChecked();
  await page.keyboard.press("Space");
  await expect(box).toBeChecked();
  await expect(page.getByText("Sponsor may now request meetings with Seller.").first()).toBeVisible();

  // Put it back as the seed has it.
  await page.keyboard.press("Space");
  await expect(box).not.toBeChecked();
  await expect(page.getByText(/Sponsor can no longer request meetings with Seller/).first()).toBeVisible();
});
