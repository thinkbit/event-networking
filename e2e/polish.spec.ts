import { expect, test, type Page } from "@playwright/test";

import { signIn } from "./helpers";

/**
 * NET-02-4: layout, photo states, keyboard use and empty states of the profile and directory
 * pages, at 375px (project "mobile-375") and 1440px (project "desktop-1440").
 * Same local stack and seed user as profile-directory.spec.ts.
 */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** Opens /profile and waits until the page is interactive (focus set before hydration would be lost). */
async function openProfile(page: Page) {
  await page.goto("/profile");
  await page.waitForLoadState("networkidle");
}

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await page.goto(`/join/EXPO2026`);
  await page.getByRole("button", { name: "Join this event" }).click();
  await expect(page).toHaveURL(/\/profile/);
});

test.describe("directory layout", () => {
  test("375px: one card per row and filters in a sheet; 1440px: grid with filters on the side", async ({ page }) => {
    await page.goto("/directory");
    const cards = page.getByRole("list").filter({ has: page.getByRole("link", { name: /view profile/ }) }).first().getByRole("listitem");
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeGreaterThan(3);

    const boxes = await Promise.all([0, 1, 2].map((i) => cards.nth(i).boundingBox()));
    const [first, second] = boxes;
    if (!first || !second) throw new Error("cards not rendered");

    if (isMobile(page)) {
      // One card per row: the second sits below the first, same left edge and width.
      expect(second.y).toBeGreaterThan(first.y + first.height - 1);
      expect(Math.abs(second.x - first.x)).toBeLessThan(2);
      // The side panel is not shown; "Filters" opens a sheet with the filter fields.
      await expect(page.getByRole("complementary", { name: "Filters" })).toBeHidden();
      await page.getByRole("button", { name: /^Filters/ }).click();
      const sheet = page.getByRole("dialog", { name: "Filters" });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByLabel("Company", { exact: true })).toBeVisible();
      await sheet.getByLabel("Group", { exact: true }).selectOption({ label: "Buyer" });
      await sheet.getByRole("button", { name: "Apply filters" }).click();
      await expect(page).toHaveURL(/group=/);
      await expect(page.getByRole("button", { name: /Filters/ })).toContainText("1");
    } else {
      // A grid: the second card sits beside the first; filters are in a column on the left.
      expect(Math.abs(second.y - first.y)).toBeLessThan(2);
      expect(second.x).toBeGreaterThan(first.x + first.width - 1);
      const side = page.getByRole("complementary", { name: "Filters" });
      await expect(side).toBeVisible();
      await expect(side.getByLabel("Company", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Filters/ })).toBeHidden();
      const sideBox = await side.boundingBox();
      expect(sideBox && sideBox.x + sideBox.width <= first.x).toBe(true);
    }
  });

  test("an empty result says what to do and Clear filters restores the list", async ({ page }) => {
    await page.goto("/directory?q=zzzzzz");
    await expect(page.getByRole("heading", { name: "No one matches these filters" })).toBeVisible();
    await page.getByRole("link", { name: "Clear filters" }).last().click();
    await expect(page).toHaveURL(/\/directory$/);
    await expect(page.getByRole("link", { name: /Sample Attendee 02/ })).toBeVisible();
  });
});

test.describe("profile photo", () => {
  test("shows a preview, a busy state and a clear error; a broken image falls back to initials", async ({ page }) => {
    await openProfile(page);
    const file = page.locator("#photo-file");

    // A file that is too large is explained before anything is sent.
    await file.setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(2 * 1024 * 1024 + 10, 1) });
    await expect(page.locator("#photo-error")).toContainText("larger than 2 MB");
    await expect(page.getByRole("button", { name: "Upload photo" })).toBeDisabled();

    // So is a file of the wrong type.
    await file.setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.locator("#photo-error")).toContainText("PNG, JPG or WebP");

    // A good file shows a preview before it is uploaded.
    await file.setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
    await expect(page.locator("#photo-error")).toHaveCount(0);
    await expect(page.getByAltText("Preview of me.png")).toBeVisible();
    await expect(page.getByText("This is a preview")).toBeVisible();

    // While it uploads the button shows a loading state.
    await page.route("**/profile", async (route) => {
      if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await page.getByRole("button", { name: "Upload photo" }).click();
    await expect(page.getByRole("button", { name: "Uploading…" })).toBeDisabled();
    await expect(page.getByText("Photo updated.")).toBeVisible();
    await expect(page.getByAltText("Photo of Sample Attendee 11").first()).toBeVisible();
    await page.unroute("**/profile");

    // A photo that cannot be loaded shows initials, not a broken image.
    await page.route("**/storage/v1/object/sign/**", (route) => route.abort());
    await page.reload();
    await expect(page.getByRole("img", { name: /No photo yet for Sample Attendee 11/ }).first()).toBeVisible();
    await expect(page.locator("img[alt^='Photo of']")).toHaveCount(0);
  });
});

test.describe("keyboard", () => {
  test("the profile form can be completed and saved with the keyboard alone", async ({ page }) => {
    test.skip(isMobile(page), "keyboard use is checked at 1440px");
    await openProfile(page);
    // Start without links (a previous run saves one), so the tab order is the same every time.
    const remove = page.getByRole("button", { name: /^Remove link/ });
    while ((await remove.count()) > 0) await remove.first().click();
    await page.getByLabel("Display name").focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Sample Attendee 11");
    await page.keyboard.press("Tab");
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Logistics Manager");
    await page.keyboard.press("Tab");
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Sample Freight Co.");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Short bio")).toBeFocused();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Looking for payment and logistics partners for sample shipments.");

    // Tab from the bio to "Add link" and press Enter: the focus moves into the new row.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Add link" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Link 1 label")).toBeFocused();
    await page.keyboard.type("Website");
    await page.keyboard.press("Tab"); // the remove button sits between the label and the address
    await expect(page.getByRole("button", { name: "Remove link 1" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Link 1 web address")).toBeFocused();
    await page.keyboard.type("https://example.ph");

    // Enter in a text field submits the form.
    await page.keyboard.press("Enter");
    await expect(page.getByText("Profile saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: /Website/ })).toHaveAttribute("href", "https://example.ph");

    // Removing the link by keyboard puts the focus back on "Add link".
    await page.getByRole("button", { name: "Remove link 1" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Add link" })).toBeFocused();
  });

  test("a long unbroken word in the bio does not stretch the page", async ({ page }) => {
    await openProfile(page);
    await page.getByLabel("Short bio").fill("https://example.ph/".concat("a".repeat(300)));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("a failed save moves the focus to the first field with an error", async ({ page }) => {
    await openProfile(page);
    await page.getByLabel("Short bio").fill("x".repeat(501));
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByLabel("Short bio")).toBeFocused();
    await expect(page.getByRole("alert").filter({ hasText: "500 characters" })).toBeVisible();
  });
});
