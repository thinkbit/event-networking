// NET-04-5: markup of the organizer controls and of the "Featured" label. Staff see the values but get
// no way to change them; owners and admins do. Every control has a label, buttons are 44 px on a phone.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/(app)/organize/matchmaking/actions", () => ({ saveWeights: vi.fn(), pinPerson: vi.fn(), unpinPerson: vi.fn() }));
vi.mock("@/app/(app)/recommendations/actions", () => ({ updateRecommendation: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { RecommendationCard } from "@/components/recommendations/recommendation-card";
import type { RecommendedPerson } from "@/lib/domain/recommendations";
import { PinManager } from "./pin-manager";
import { PreviewCard } from "./preview-card";
import { WeightsForm } from "./weights-form";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const person = (extra: Partial<RecommendedPerson> = {}): RecommendedPerson => ({
  id: "c0000000-0000-4000-8000-000000000010",
  name: "Sample Attendee 10",
  company: "Sample Telco Sponsor",
  jobTitle: "Marketing Lead",
  photoPath: null,
  groupId: null,
  score: 0,
  reasons: [],
  ...extra,
});
const tagOf = (html: string, needle: string) => html.match(new RegExp(`<[a-z]+[^>]*${needle}[^>]*>`))?.[0] ?? "";

describe("Featured label", () => {
  const card = (p: RecommendedPerson) =>
    renderToStaticMarkup(
      <ul>
        <RecommendationCard person={p} eventId={EVENT} mode="recommended" groupName="Sponsor" photoUrl={null} />
      </ul>,
    );

  it("is shown on a featured person, in words (not only an icon)", () => {
    const html = card(person({ featured: true }));
    expect(html).toContain("Featured");
    expect(html).toContain("Suggested by the event organizers."); // no reasons: say who suggested them
  });

  it("is not shown on an ordinary recommendation, whose reasons are listed as before", () => {
    const html = card(person({ reasons: ["Offers Payments, which you look for"] }));
    expect(html).not.toContain("Featured");
    expect(html).toContain("Offers Payments, which you look for");
  });

  it("keeps the reasons of a featured person who also matches", () => {
    const html = card(person({ featured: true, reasons: ["You are both interested in AI"] }));
    expect(html).toContain("Featured");
    expect(html).toContain("You are both interested in AI");
    expect(html).not.toContain("Suggested by the event organizers.");
  });

  it("still has Save and Skip, named for the person", () => {
    const html = card(person({ featured: true }));
    expect(html).toContain('aria-label="Save Sample Attendee 10"');
    expect(html).toContain('aria-label="Skip Sample Attendee 10"');
  });
});

describe("PreviewCard", () => {
  const html = (p: RecommendedPerson) => renderToStaticMarkup(<ul><PreviewCard person={p} rank={3} groupName="Sponsor" /></ul>);

  it("shows rank, score and reasons, and has nothing to click that changes data", () => {
    const out = html(person({ score: 25, reasons: ["Offers Payments, which you look for"] }));
    expect(out).toContain("#3");
    expect(out).toContain("Score 25");
    expect(out).toContain("Offers Payments, which you look for");
    expect(out).not.toContain("<button");
  });

  it("labels a featured person", () => {
    expect(html(person({ featured: true }))).toContain("Featured");
    expect(html(person())).not.toContain("Featured");
  });

  it("never shows an email, badge code or user id", () => {
    expect(html(person())).not.toMatch(/@example|mailto:|badge_code|user_id/i);
  });
});

describe("WeightsForm", () => {
  const weights = { sharedInterest: 2, offerMeetsSeek: 4, groupPair: 1 };

  it("gives an owner or admin three labelled number fields from 0 to 5 and Save and Reset buttons", () => {
    const html = renderToStaticMarkup(<WeightsForm eventId={EVENT} weights={weights} canEdit />);
    for (const label of ["Shared interests", "Offer meets seek", "Group pair"]) {
      expect(html).toContain(`>${label}</label>`);
    }
    for (const key of ["sharedInterest", "offerMeetsSeek", "groupPair"]) {
      const input = tagOf(html, `id="weight-${key}"`);
      expect(input).toContain('type="number"');
      expect(input).toContain('min="0"');
      expect(input).toContain('max="5"');
      expect(input).not.toMatch(/\sdisabled=""/);
      expect(input).toContain(`aria-describedby="weight-${key}-hint"`);
      expect(html).toContain(`id="weight-${key}-hint"`);
    }
    expect(html).toContain("Save weights");
    expect(html).toContain("Restore defaults");
  });

  it("tells what each step is worth", () => {
    const html = renderToStaticMarkup(<WeightsForm eventId={EVENT} weights={{ sharedInterest: 3, offerMeetsSeek: 0, groupPair: 5 }} canEdit />);
    expect(html).toContain("Each is worth 15 points.");
    expect(html).toContain("Each is worth 0 points.");
    expect(html).toContain("Each is worth 25 points.");
    expect(html).toContain("This event uses custom weights.");
  });

  it("says when the defaults are in use", () => {
    expect(renderToStaticMarkup(<WeightsForm eventId={EVENT} weights={weights} canEdit />)).toContain("This event uses the defaults.");
  });

  it("shows staff the values, disabled, with no Save button and an explanation", () => {
    const html = renderToStaticMarkup(<WeightsForm eventId={EVENT} weights={weights} canEdit={false} />);
    for (const key of ["sharedInterest", "offerMeetsSeek", "groupPair"]) expect(tagOf(html, `id="weight-${key}"`)).toMatch(/\sdisabled=""/);
    expect(html).not.toContain("Save weights");
    expect(html).not.toContain("Restore defaults");
    expect(html).toContain("Only owners and admins can change the weights");
  });
});

describe("PinManager", () => {
  const groups = [{ id: "f1", name: "Buyer" }, { id: "f3", name: "Sponsor" }];
  const people = [{ id: "c10", name: "Sample Attendee 10", company: "Sample Telco Sponsor", groupName: "Sponsor" }];
  const pins = [{ id: "p1", attendeeId: "c10", attendeeName: "Sample Attendee 10", groupId: "f1", groupName: "Buyer" }];
  const render = (canEdit: boolean, p = pins) =>
    renderToStaticMarkup(<PinManager eventId={EVENT} pins={p} groups={groups} people={people} peopleTruncated={false} canEdit={canEdit} />);

  it("lets an owner or admin pick a person and a group (labelled), pin, and remove a pin with a button that names both", () => {
    const html = render(true);
    expect(html).toContain('for="pin-person"');
    expect(html).toContain('for="pin-group"');
    expect(html).toContain("Sample Attendee 10 (Sponsor)");
    expect(html).toContain(">Pin<");
    expect(html).toContain('aria-label="Remove Sample Attendee 10 from Buyer"');
    expect(html).toContain(">Remove<"); // the visible word is inside the accessible name
    expect(html).toContain("Sample Attendee 10</span> is featured to everyone in");
  });

  it("shows staff the pins but no way to add or remove one", () => {
    const html = render(false);
    expect(html).toContain("is featured to everyone in");
    expect(html).not.toContain("pin-person");
    expect(html).not.toContain(">Remove<");
    expect(html).toContain("Only owners and admins can pin or unpin people.");
  });

  it("explains an empty list", () => {
    const html = render(true, []);
    expect(html).toContain("No one is featured yet");
    expect(html).not.toContain("Pinned people");
  });

  it("asks for groups first when the event has none", () => {
    const html = renderToStaticMarkup(<PinManager eventId={EVENT} pins={[]} groups={[]} people={people} peopleTruncated={false} canEdit />);
    expect(html).toContain("Create attendee groups");
    expect(html).not.toContain("pin-person");
  });

  it("says when only the first attendees are listed", () => {
    const html = renderToStaticMarkup(<PinManager eventId={EVENT} pins={[]} groups={groups} people={people} peopleTruncated canEdit />);
    expect(html).toContain("Only the first 1 attendees by name are listed.");
  });
});
