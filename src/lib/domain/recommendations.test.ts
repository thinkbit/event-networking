import { describe, expect, it } from "vitest";

import type { GroupRule, MatchAttendee } from "./matching";
import {
  buildRecommendations,
  candidateToMatchAttendee,
  recommendationParamsSchema,
  type CandidateRow,
} from "./recommendations";

const BUYER = "g-buyer";
const SELLER = "g-seller";
const RULES: GroupRule[] = [
  { fromGroupId: BUYER, toGroupId: SELLER },
  { fromGroupId: SELLER, toGroupId: BUYER },
];

const TAGS: Record<string, string> = { cloud: "Cloud hosting", ai: "AI", pay: "Payments", fin: "Fintech" };
const tagName = (id: string) => TAGS[id];

function me(tags: Partial<MatchAttendee["tags"]> = {}): MatchAttendee {
  return { id: "me", name: "Sample Me", groupId: BUYER, tags: { interest: [], offer: [], seek: [], ...tags } };
}

function row(id: string, name: string, extra: Partial<CandidateRow> = {}): CandidateRow {
  return {
    attendee_id: id,
    name,
    company: "Sample Co",
    job_title: "Sample Role",
    photo_path: null,
    group_id: SELLER,
    interest_ids: [],
    offer_ids: [],
    seek_ids: [],
    ...extra,
  };
}

describe("recommendationParamsSchema", () => {
  const eventId = "e0000000-0000-4000-8000-000000000001";

  it("defaults the limit to 20", () => {
    expect(recommendationParamsSchema.parse({ eventId })).toEqual({ eventId, limit: 20 });
  });

  it("rejects a bad event id and a limit outside 1-20", () => {
    expect(recommendationParamsSchema.safeParse({ eventId: "not-a-uuid" }).success).toBe(false);
    expect(recommendationParamsSchema.safeParse({ eventId, limit: 0 }).success).toBe(false);
    expect(recommendationParamsSchema.safeParse({ eventId, limit: 21 }).success).toBe(false);
    expect(recommendationParamsSchema.safeParse({ eventId, limit: 1.5 }).success).toBe(false);
  });
});

describe("candidateToMatchAttendee", () => {
  it("maps tag ids per kind and tolerates nulls", () => {
    const a = candidateToMatchAttendee(row("x", "X", { interest_ids: ["ai"], offer_ids: null, seek_ids: ["pay"] }));
    expect(a).toEqual({ id: "x", name: "X", groupId: SELLER, tags: { interest: ["ai"], offer: [], seek: ["pay"] } });
  });
});

describe("buildRecommendations", () => {
  it("shows the reason in plain words, e.g. 'Offers Cloud hosting, which you look for'", () => {
    const result = buildRecommendations(me({ seek: ["cloud"] }), [row("a", "Sample A", { offer_ids: ["cloud"] })], RULES, tagName);
    expect(result).toHaveLength(1);
    expect(result[0].reasons).toContain("Offers Cloud hosting, which you look for");
    expect(result[0]).toMatchObject({ id: "a", name: "Sample A", company: "Sample Co", jobTitle: "Sample Role" });
  });

  it("describes every factor: shared interest, both offer/seek directions and the group pair", () => {
    const viewer = me({ interest: ["ai"], offer: ["pay"], seek: ["cloud"] });
    const [person] = buildRecommendations(
      viewer,
      [row("a", "Sample A", { interest_ids: ["ai"], offer_ids: ["cloud"], seek_ids: ["pay"] })],
      RULES,
      tagName,
    );
    expect(person.reasons).toEqual([
      "You are both interested in AI",
      "Looks for Payments, which you offer",
      "Offers Cloud hosting, which you look for",
      "Your attendee groups are meant to meet",
    ]);
  });

  it("ranks by score, highest first", () => {
    const viewer = me({ interest: ["ai"], seek: ["cloud"] });
    const rows = [
      row("weak", "Aaa Weak", { interest_ids: ["ai"] }),
      row("strong", "Zzz Strong", { offer_ids: ["cloud"], interest_ids: ["ai"] }),
    ];
    expect(buildRecommendations(viewer, rows, RULES, tagName).map((p) => p.id)).toEqual(["strong", "weak"]);
  });

  it("orders equal scores by name, whatever order the database returns them in", () => {
    const viewer = me({ interest: ["ai"] });
    const rows = [
      row("3", "Sample Carla", { interest_ids: ["ai"] }),
      row("1", "Sample Ben", { interest_ids: ["ai"] }),
      row("2", "Sample Ana", { interest_ids: ["ai"] }),
    ];
    const names = buildRecommendations(viewer, rows, RULES, tagName).map((p) => p.name);
    expect(names).toEqual(["Sample Ana", "Sample Ben", "Sample Carla"]);
    expect(buildRecommendations(viewer, [...rows].reverse(), RULES, tagName).map((p) => p.name)).toEqual(names);
  });

  it("keeps only the top 20", () => {
    const rows = Array.from({ length: 35 }, (_, i) =>
      row(`id-${String(i).padStart(2, "0")}`, `Sample Attendee ${String(i).padStart(2, "0")}`, { interest_ids: ["ai"] }),
    );
    const result = buildRecommendations(me({ interest: ["ai"] }), rows, RULES, tagName);
    expect(result).toHaveLength(20);
    expect(result[0].name).toBe("Sample Attendee 00");
    expect(result[19].name).toBe("Sample Attendee 19");
  });

  it("never shows a pair whose groups may not meet, even if the database returned it", () => {
    const rows = [row("same", "Sample Same Group", { group_id: BUYER, interest_ids: ["ai"] })];
    expect(buildRecommendations(me({ interest: ["ai"] }), rows, RULES, tagName)).toEqual([]);
  });

  it("never shows the attendee themself", () => {
    const rows = [row("me", "Sample Me", { interest_ids: ["ai"] })];
    expect(buildRecommendations(me({ interest: ["ai"] }), rows, [], tagName)).toEqual([]);
  });

  it("drops candidates with nothing in common", () => {
    expect(buildRecommendations(me({ interest: ["ai"] }), [row("a", "Sample A", { interest_ids: ["fin"] })], RULES, tagName)).toEqual([]);
  });

  it("returns an empty list for an attendee without tags", () => {
    const rows = [row("a", "Sample A", { interest_ids: ["ai"], offer_ids: ["cloud"], seek_ids: ["pay"] })];
    expect(buildRecommendations(me(), rows, RULES, tagName)).toEqual([]);
  });

  it("does not show a raw id when a tag name is unknown", () => {
    const [person] = buildRecommendations(me({ interest: ["gone"] }), [row("a", "Sample A", { interest_ids: ["gone"] })], RULES, tagName);
    expect(person.reasons[0]).toBe("You are both interested in a tag");
  });

  it("respects a smaller limit", () => {
    const rows = [row("1", "Sample A", { interest_ids: ["ai"] }), row("2", "Sample B", { interest_ids: ["ai"] })];
    expect(buildRecommendations(me({ interest: ["ai"] }), rows, RULES, tagName, { limit: 1 })).toHaveLength(1);
  });
});
