import { expect, test, type Page } from "@playwright/test";

import { expectNoSeriousViolations } from "./support/axe";
import { signInWithEmailCode } from "./support/sign-in";

/**
 * NET-03-5: onboarding questions, at 375 px and 1440 px (the two Playwright projects).
 *  - the organizer adds a required single-choice question with two answers, each mapped to a tag;
 *  - the attendee is sent to the questions before recommendations, cannot skip the required one,
 *    and the answer becomes an interest on their profile;
 *  - the attendee changes the answer on /profile and the interest follows;
 *  - axe finds no critical or serious issue on the questions editor and the attendee questions screen.
 *
 * Needs the local stack with supabase/seed.sql (fake data only, see README "Local development").
 * Sample Attendee 03 (buyer, joined) has the interest Agritech and nothing else, so the test can
 * tell an interest given by an answer (Fintech) from the seed one. The question is deleted at the
 * end, and the last answer is Agritech, so the seed is as before (Fintech removed, Agritech kept).
 */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const ATTENDEE_EMAIL = "attendee03@example.ph";
const ORGANIZER_EMAIL = "organizer01@example.com";
const PROMPT = "What brings you to the sample expo?";

async function signInAs(page: Page, email: string) {
  await page.context().clearCookies();
  await signInWithEmailCode(page, email);
}

/** Waits until the confirmation toasts are gone: axe would measure a toast's contrast in the middle of its fade. */
const toastsGone = (page: Page) => expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function openEditor(page: Page) {
  await page.goto(`/organize/interests/questions?event=${EVENT}`);
  await expect(page.getByRole("heading", { name: "Onboarding questions", level: 1 })).toBeVisible();
}

/** Deletes every copy of the test question (also ones left by an interrupted run). */
async function deleteQuestions(page: Page) {
  await openEditor(page);
  const remove = page.getByRole("button", { name: `Delete question ${PROMPT}` });
  for (let left = await remove.count(); left > 0; left -= 1) {
    await remove.first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(remove).toHaveCount(left - 1);
  }
}

test.beforeEach(async ({ page }) => {
  await signInAs(page, ORGANIZER_EMAIL);
  await deleteQuestions(page);
});

test.afterEach(async ({ page }) => {
  await signInAs(page, ORGANIZER_EMAIL);
  await deleteQuestions(page);
});

test("organizer adds a required question; the attendee answers it before recommendations and changes it on the profile", async ({
  page,
}, info) => {
  // --- Organizer (signed in by beforeEach): the editor, empty and then with a question.
  await openEditor(page);
  await expectNoSeriousViolations(page, "onboarding questions editor (empty)", info);
  expect(await noSidewaysScroll(page), "editor").toBe(true);

  await page.getByLabel("Question", { exact: true }).fill(PROMPT);
  await page.getByLabel("Answers", { exact: true }).selectOption("single");
  await page.getByLabel(/^Required/).check();
  await page.getByRole("button", { name: "Add question" }).click();
  const card = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: PROMPT }) });
  await expect(card).toBeVisible();
  await expect(card.getByText("Required", { exact: true })).toBeVisible();
  await expect(card.getByText("No answers yet: attendees do not see it")).toBeVisible();

  const addAnswer = page.getByRole("form", { name: `Add an answer to ${PROMPT}` });
  await addAnswer.getByLabel("Tag it adds").selectOption({ label: "Fintech" });
  await addAnswer.getByLabel(/Answer text/).fill("Payments for my shop");
  await addAnswer.getByRole("button", { name: "Add answer" }).click();
  await expect(card.getByText("Payments for my shop")).toBeVisible();
  await addAnswer.getByLabel("Tag it adds").selectOption({ label: "Agritech" });
  await addAnswer.getByRole("button", { name: "Add answer" }).click();
  await expect(card.getByRole("list", { name: `Answers to ${PROMPT}` }).getByRole("listitem")).toHaveCount(2);

  // The edit form open, too.
  await page.getByRole("button", { name: `Edit question ${PROMPT}` }).click();
  await expect(page.getByRole("form", { name: `Edit question ${PROMPT}` })).toBeVisible();
  await toastsGone(page);
  await expectNoSeriousViolations(page, "onboarding questions editor (question with answers, editing)", info);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: `Edit question ${PROMPT}` })).toBeFocused();

  // --- Attendee: recommendations wait for the questions.
  await signInAs(page, ATTENDEE_EMAIL);
  await page.goto("/recommendations");
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("heading", { name: "A few questions", level: 1 })).toBeVisible();
  const question = page.getByRole("group", { name: new RegExp(PROMPT) });
  await expect(question).toBeVisible();
  await expect(question.getByRole("radio")).toHaveCount(2);
  await expectNoSeriousViolations(page, "attendee questions screen", info);
  expect(await noSidewaysScroll(page), "attendee questions").toBe(true);

  // The required question cannot be skipped: the message is tied to the question and read out.
  await page.getByRole("button", { name: "Save and see recommendations" }).click();
  await expect(question.getByRole("alert")).toHaveText(`Answer "${PROMPT}". It is required.`);
  await expect(question).toHaveAttribute("aria-invalid", "true");
  await expectNoSeriousViolations(page, "attendee questions screen with a required-question message", info);

  // Answer it: the interest Fintech is added, and recommendations open.
  await question.getByRole("radio", { name: /Payments for my shop/ }).check();
  await page.getByRole("button", { name: "Save and see recommendations" }).click();
  await expect(page).toHaveURL(/\/recommendations$/);
  await expect(page.getByRole("heading", { name: "Recommended for you", level: 1 })).toBeVisible();

  // --- Profile: the answer and the interest it gave.
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Your answers", level: 2 })).toBeVisible();
  const answers = page.getByRole("group", { name: new RegExp(PROMPT) });
  await expect(answers.getByRole("radio", { name: /Payments for my shop/ })).toBeChecked();
  await expect(page.getByRole("region", { name: "Interests" }).getByRole("button", { name: "Fintech, interest", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Change the answer to Agritech: Fintech goes, Agritech (already an interest) stays.
  await answers.getByRole("radio", { name: /Agritech/ }).check();
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(page.getByText("Your answers are saved.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Interests" }).getByRole("button", { name: "Fintech, interest", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.getByRole("region", { name: "Interests" }).getByRole("button", { name: "Agritech, interest", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
