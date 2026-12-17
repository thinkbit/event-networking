import { expect, test, type Page } from "@playwright/test";

import { expectNoSeriousViolations } from "./support/axe";
import { signInWithEmailCode } from "./support/sign-in";

/**
 * NET-08-5: axe on every sponsor lead screen (critical and serious issues fail the test) and the
 * 375 px / 1440 px layout: the page never scrolls sideways, a wide table scrolls inside its card and
 * can be reached with the keyboard. Needs the local stack and seed (see sponsor-leads.spec.ts).
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const OTHER_EVENT = "e0000000-0000-4000-8000-000000000002";
const SPONSOR = "c0000000-0000-4000-8000-000000000005";

async function signInAs(page: Page, email: string) {
  await page.context().clearCookies();
  await signInWithEmailCode(page, email);
}

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("axe: the organizer sponsor list and lead report have no critical or serious issues", async ({ page }, info) => {
  await signInAs(page, "organizer01@example.com");
  const pages: [string, string][] = [
    ["sponsor list", `/organize/leads?event=${EVENT}`],
    ["lead report", `/organize/leads/${SPONSOR}?event=${EVENT}`],
    ["lead report, page past the end", `/organize/leads/${SPONSOR}?event=${EVENT}&page=9`],
  ];
  for (const [name, url] of pages) {
    await page.goto(url);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await expectNoSeriousViolations(page, name, info);
  }
});

test("axe: the staff view (no CSV button) and the empty list have no critical or serious issues", async ({ page }, info) => {
  await signInAs(page, "organizer02@example.com");
  await page.goto(`/organize/leads/${SPONSOR}?event=${EVENT}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await expectNoSeriousViolations(page, "lead report as staff", info);

  await signInAs(page, "organizer03@example.com");
  await page.goto(`/organize/leads?event=${OTHER_EVENT}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await expectNoSeriousViolations(page, "sponsor list, no sponsors", info);
});

test("axe: My leads (sponsor, with notes) and the page for a non-sponsor have no critical or serious issues", async ({ page }, info) => {
  await signInAs(page, "attendee05@example.ph");
  await page.goto("/leads");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await expect(page.getByRole("table", { name: "My leads" })).toBeVisible();
  await expectNoSeriousViolations(page, "My leads", info);

  await signInAs(page, "attendee01@example.ph");
  await page.goto("/leads");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await expectNoSeriousViolations(page, "My leads (not a sponsor)", info);
});

test("layout: the lead tables scroll inside their card and the page does not scroll sideways", async ({ page }, info) => {
  const narrow = info.project.name.startsWith("mobile");

  await signInAs(page, "organizer01@example.com");
  for (const [url, name] of [
    [`/organize/leads?event=${EVENT}`, /Sponsors and exhibitors of this event/],
    [`/organize/leads/${SPONSOR}?event=${EVENT}`, /Leads of Sample Cloud Sponsor/],
  ] as const) {
    await page.goto(url);
    const region = page.getByRole("region", { name });
    await region.waitFor();
    expect(await noSidewaysScroll(page)).toBe(true);
    const { scrollWidth, clientWidth } = await region.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
    if (narrow) expect(scrollWidth).toBeGreaterThan(clientWidth);
    // Keyboard: the card takes focus and shows a ring.
    await region.focus();
    await expect(region).toBeFocused();
    expect(await region.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe("none");
  }
  // The download button is reachable and visible at this width.
  await page.goto(`/organize/leads/${SPONSOR}?event=${EVENT}`);
  await expect(page.getByRole("button", { name: /Download CSV of the leads of Sample Cloud Sponsor/ })).toBeVisible();

  await signInAs(page, "attendee05@example.ph");
  await page.goto("/leads");
  await page.getByRole("region", { name: "My leads" }).waitFor();
  expect(await noSidewaysScroll(page)).toBe(true);
});
