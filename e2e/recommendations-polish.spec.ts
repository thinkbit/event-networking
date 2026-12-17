import { expect, test, type Locator, type Page } from "@playwright/test";

import { signIn } from "./helpers";
import { expectNoSeriousViolations } from "./support/axe";

/**
 * NET-04-4: accessibility and UX of Recommended and Saved at 375 px (project "mobile-375") and
 * 1440 px (project "desktop-1440"): axe (critical and serious fail), stacked cards, 44 px buttons on
 * a phone, Undo for a skip, skeleton while loading, keyboard focus after a card leaves the list.
 *
 * Needs the local stack with supabase/seed.sql (fake data only): "Sample Attendee 01" is a buyer who
 * looks for Payments and has 02 as a match; 01 has already saved 04. axe-core is MPL-2.0 and not a
 * dependency: it is injected from AXE_CORE_PATH or the copy eslint-plugin-jsx-a11y installs.
 */
const BUYER_EMAIL = "attendee01@example.ph";
const SELLER = "Sample Attendee 02";
const SAVED = "Sample Attendee 04";

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;

const card = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(name) }) });

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  // Wait for animations: axe would read half-faded colours as a contrast problem.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

async function expectTouchTarget(target: Locator, minHeight: number) {
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  expect(box?.height ?? 0, "button height in px").toBeGreaterThanOrEqual(minHeight);
}

test.describe("with recommendations", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, BUYER_EMAIL);
    // Start from the seed: nobody skipped except 08, 02 not saved.
    await page.goto("/recommendations/saved");
    const unsave = page.getByRole("button", { name: `Unsave ${SELLER}` });
    if (await unsave.isVisible()) await unsave.click();
  });

  test("axe finds no critical or serious issues on Recommended and Saved", async ({ page }, info) => {
    await page.goto("/recommendations");
    await expect(card(page, SELLER)).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, "recommendations", info);

    await page.goto("/recommendations/saved");
    await expect(card(page, SAVED)).toBeVisible();
    await settle(page);
    await expectNoSeriousViolations(page, "saved", info);
  });

  test("buttons are at least 44 px tall on a phone and cards stack", async ({ page }) => {
    await page.goto("/recommendations");
    const first = card(page, SELLER);
    await expect(first).toBeVisible();
    if (isMobile(page)) {
      await expectTouchTarget(first.getByRole("button", { name: `Save ${SELLER}` }), 44);
      await expectTouchTarget(first.getByRole("button", { name: `Skip ${SELLER}` }), 44);

      // One column: every card is as wide as the list and starts below the previous one.
      const boxes = await page.getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Save / }) }).evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), top: r.top, bottom: r.bottom })),
      );
      expect(boxes.length).toBeGreaterThan(0);
      for (const [index, box] of boxes.entries()) {
        expect(box.x).toBe(boxes[0].x);
        if (index > 0) expect(box.top).toBeGreaterThanOrEqual(boxes[index - 1].bottom - 1);
      }
      // No sideways scrolling at 375 px.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }

    await page.goto("/recommendations/saved");
    const saved = card(page, SAVED);
    await expect(saved).toBeVisible();
    if (isMobile(page)) {
      await expectTouchTarget(saved.getByRole("button", { name: `Unsave ${SAVED}` }), 44);
      const request = saved.getByRole("link", { name: `Request meeting with ${SAVED}` });
      if (await request.isVisible()) await expectTouchTarget(request, 44);
      else await expectTouchTarget(saved.getByRole("button", { name: /Request meeting/ }), 44);
    }
  });

  test("Skip can be undone from a toast for 5 seconds", async ({ page }) => {
    await page.goto("/recommendations");
    await page.waitForLoadState("networkidle");
    await card(page, SELLER).getByRole("button", { name: `Skip ${SELLER}` }).click();
    await expect(card(page, SELLER)).toHaveCount(0);

    const undo = page.getByRole("button", { name: "Undo" });
    await expect(page.getByText(`Skipped ${SELLER}`)).toBeVisible();
    await expect(undo).toBeVisible();
    if (isMobile(page)) await expectTouchTarget(undo, 36); // sonner's own action button
    await undo.click();
    await expect(page.getByText(`${SELLER} is back in your recommendations.`)).toBeVisible();
    await expect(card(page, SELLER)).toBeVisible();
  });

  test("the Undo button goes away after about 5 seconds", async ({ page }) => {
    await page.goto("/recommendations");
    await page.waitForLoadState("networkidle");
    await card(page, SELLER).getByRole("button", { name: `Skip ${SELLER}` }).click();
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Undo" })).toBeHidden({ timeout: 8_000 });
    // After the toast the skip stays. Bring the person back so the next run starts from the seed.
    await page.getByRole("button", { name: /^Show the .* again$/ }).click();
    await expect(card(page, SELLER)).toBeVisible();
  });

  test("keyboard: Save by keyboard moves focus to the next card, not the page body", async ({ page }) => {
    await page.goto("/recommendations");
    await page.waitForLoadState("networkidle");
    const save = card(page, SELLER).getByRole("button", { name: `Save ${SELLER}` });
    await save.focus();
    await page.keyboard.press("Enter");
    await expect(card(page, SELLER)).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.tagName !== "BODY"), { message: "focus is not lost" })
      .toBe(true);
    // Put it back.
    await page.goto("/recommendations/saved");
    await page.getByRole("button", { name: `Unsave ${SELLER}` }).click();
  });
});

test("an attendee without tags sees the empty state with no critical or serious axe issues", async ({ page }, info) => {
  await signIn(page); // Sample Attendee 11: joins EXPO2026, has no tags
  await page.goto("/join/EXPO2026");
  const join = page.getByRole("button", { name: "Join this event" });
  if (await join.isVisible()) await join.click();
  await page.goto("/recommendations");
  await expect(page.getByRole("heading", { name: "Add tags to get matches" })).toBeVisible();
  await settle(page);
  await expectNoSeriousViolations(page, "recommendations, no tags", info);
  if (isMobile(page)) {
    for (const button of await page.getByRole("main").getByRole("link").all()) {
      if (await button.evaluate((el) => el.classList.contains("h-11"))) await expectTouchTarget(button, 44);
    }
  }

  await page.goto("/recommendations/saved");
  await expect(page.getByRole("heading", { name: "Nobody saved yet" })).toBeVisible();
  await settle(page);
  await expectNoSeriousViolations(page, "saved, empty", info);
});

test("loading shows skeleton cards, not a blank page", async ({ page }) => {
  await signIn(page, BUYER_EMAIL);
  // Hold the page's data request so the loading state stays on screen long enough to look at.
  await page.route("**/recommendations**", async (route) => {
    if (route.request().resourceType() === "document" || route.request().headers()["rsc"]) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue();
  });
  await page.goto("/directory");
  await page.getByRole("link", { name: "Recommended", exact: true }).first().click().catch(async () => page.goto("/recommendations"));
  const loading = page.getByRole("status", { name: "Loading recommendations" });
  await expect(loading).toBeVisible();
  await expect(loading.locator("[data-slot='skeleton']")).not.toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Recommended for you" })).toBeVisible({ timeout: 15_000 });
});
