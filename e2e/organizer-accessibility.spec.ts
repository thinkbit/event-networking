import { expect, test } from "@playwright/test";

import { expectNoSeriousViolations } from "./support/axe";
import { signInWithEmailCode } from "./support/sign-in";

const EVENT = "e0000000-0000-4000-8000-000000000001";

test("axe: dashboard, meetings table and exports have no critical or serious issues", async ({ page }, info) => {
  await signInWithEmailCode(page, "organizer01@example.com");
  const pages: [string, string][] = [
    ["dashboard (all days)", `/organize?event=${EVENT}`],
    ["dashboard (one day)", `/organize?event=${EVENT}&day=2026-12-10`],
    ["meetings table and exports", `/organize/meetings?event=${EVENT}`],
    ["meetings table, no match", `/organize/meetings?event=${EVENT}&status=held`],
  ];
  for (const [name, url] of pages) {
    await page.goto(url);
    // The page itself, not its loading skeleton (the skeleton has no heading).
    await page.getByRole("heading", { level: 1 }).waitFor();
    await expectNoSeriousViolations(page, name, info);
  }
});

test("layout: figures stack at 375px, the meetings table scrolls inside its card, and it works with the keyboard", async ({ page }, info) => {
  await signInWithEmailCode(page, "organizer01@example.com");
  const narrow = info.project.name.startsWith("mobile");
  const noSidewaysScroll = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

  // Dashboard: the figure cards are one column on a phone and three columns on a desktop.
  await page.goto(`/organize?event=${EVENT}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  const lefts = await page.locator("dl > div, dl > [data-slot=card]").evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().left)),
  );
  expect(lefts.length).toBeGreaterThanOrEqual(6);
  const columns = new Set(lefts).size;
  if (narrow) expect(columns).toBe(1);
  else expect(columns).toBe(3);
  expect(await noSidewaysScroll()).toBe(true);

  // Meetings: the page does not scroll sideways; on a phone the table does, inside its own card.
  await page.goto(`/organize/meetings?event=${EVENT}`);
  const region = page.getByRole("region", { name: /Meetings of this event/ });
  await region.waitFor();
  expect(await noSidewaysScroll()).toBe(true);
  const { scrollWidth, clientWidth } = await region.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  if (narrow) expect(scrollWidth).toBeGreaterThan(clientWidth);

  // Keyboard: the scrolling card can be reached with Tab and shows a focus ring.
  await region.focus();
  await expect(region).toBeFocused();
  const ring = await region.evaluate((el) => getComputedStyle(el).boxShadow);
  expect(ring).not.toBe("none");
});
