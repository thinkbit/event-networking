// NET-04-4: markup of the recommendation card and the loading skeleton: 44 px touch targets on a phone,
// names for every button, a visible reason when Request meeting is off, and a labelled loading region.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/(app)/recommendations/actions", () => ({ updateRecommendation: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import type { RecommendedPerson } from "@/lib/domain/recommendations";
import { RecommendationCard } from "./recommendation-card";
import { RecommendationsSkeleton } from "./recommendations-skeleton";
import { PAGE_TITLE_ID, TOUCH_TARGET } from "./styles";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const PERSON: RecommendedPerson = {
  id: "c0000000-0000-4000-8000-000000000002",
  name: "Sample Attendee 02",
  company: "Sample Co.",
  jobTitle: "Sales Lead",
  photoPath: null,
  groupId: null,
  score: 30,
  reasons: ["Offers Payments, which you look for"],
};

const render = (mode: "recommended" | "saved", canRequest = false) =>
  renderToStaticMarkup(
    <ul>
      <RecommendationCard person={PERSON} eventId={EVENT} mode={mode} groupName="Seller" photoUrl={null} canRequest={canRequest} />
    </ul>,
  );

/** The opening tag of the first element that matches. */
const tagOf = (html: string, needle: string) => html.match(new RegExp(`<[a-z]+[^>]*${needle}[^>]*>`))?.[0] ?? "";

describe("touch targets", () => {
  it("is 44 px tall on a phone and the normal size from the sm breakpoint", () => {
    expect(TOUCH_TARGET).toBe("h-11 sm:h-9");
  });

  it("gives Save and Skip the touch target and a name that says who", () => {
    const html = render("recommended");
    for (const label of ["Save Sample Attendee 02", "Skip Sample Attendee 02"]) {
      const tag = tagOf(html, `aria-label="${label}"`);
      expect(tag, label).toContain("h-11");
      expect(tag, label).toContain("sm:h-9");
    }
  });

  it("gives Unsave and the Request meeting link the touch target in the Saved list", () => {
    const html = render("saved", true);
    expect(tagOf(html, 'aria-label="Unsave Sample Attendee 02"')).toContain("h-11");
    const link = tagOf(html, 'aria-label="Request meeting with Sample Attendee 02"');
    expect(link).toContain("h-11");
    expect(link).toContain(`href="/requests?to=${PERSON.id}"`);
  });
});

describe("Request meeting when it is not possible", () => {
  it("is a disabled button, with the reason in visible text that the button points to", () => {
    const html = render("saved", false);
    const button = tagOf(html, "disabled");
    expect(button).toContain(`aria-describedby="why-no-request-${PERSON.id}"`);
    expect(button).toContain("h-11");
    expect(html).toContain(`id="why-no-request-${PERSON.id}"`);
    expect(html).toContain("Not available right now");
    expect(html).not.toContain("title=");
  });

  it("is not shown on the recommendations (Save and Skip only)", () => {
    expect(render("recommended")).not.toContain("Request meeting");
  });
});

describe("RecommendationsSkeleton", () => {
  const html = renderToStaticMarkup(<RecommendationsSkeleton />);

  it("shows card-shaped placeholders, not a blank page", () => {
    expect(html.match(/data-slot="skeleton"/g)?.length ?? 0).toBeGreaterThan(8);
    expect(html.match(/<li /g)).toHaveLength(4);
  });

  it("is one labelled, busy status region and keeps the button size so the page does not jump", () => {
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-label="Loading recommendations"');
    expect(html).toMatch(/class="[^"]*\bh-11\b[^"]*\bsm:h-9\b/);
  });

  it("hides the placeholder cards from screen readers", () => {
    expect(html.match(/<li [^>]*aria-hidden="true"/g)).toHaveLength(4);
  });
});

it("the page title id is a stable focus target", () => {
  expect(PAGE_TITLE_ID).toBe("matchmaking-title");
});
