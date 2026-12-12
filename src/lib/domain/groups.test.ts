import { describe, expect, it } from "vitest";

import {
  ASSIGNMENT_PAGE_SIZE,
  assignmentHref,
  buildRuleGrid,
  countByGroup,
  createGroupInput,
  describeRules,
  filterAssignments,
  groupReach,
  isLastRule,
  liveRules,
  normalizeGroupName,
  pageAssignments,
  parseAssignmentQuery,
  ruleStatus,
  setAttendeeGroupInput,
  setGroupRuleInput,
  type AssignmentRow,
} from "./groups";
import { isGroupPairAllowed, type GroupRule } from "./matching";

const BUYER = { id: "f0000000-0000-4000-8000-000000000001", name: "Buyer" };
const SELLER = { id: "f0000000-0000-4000-8000-000000000002", name: "Seller" };
const SPONSOR = { id: "f0000000-0000-4000-8000-000000000003", name: "Sponsor" };
const SPEAKER = { id: "f0000000-0000-4000-8000-000000000004", name: "Speaker" };
const GROUPS = [BUYER, SELLER, SPONSOR, SPEAKER];
const EVENT = "e0000000-0000-4000-8000-000000000001";

const both = (a: { id: string }, b: { id: string }): GroupRule[] => [
  { fromGroupId: a.id, toGroupId: b.id },
  { fromGroupId: b.id, toGroupId: a.id },
];
/** The seed rules: buyer<->seller, buyer<->sponsor, buyer<->speaker, seller<->speaker. */
const SEED_RULES: GroupRule[] = [...both(BUYER, SELLER), ...both(BUYER, SPONSOR), ...both(BUYER, SPEAKER), ...both(SELLER, SPEAKER)];

describe("buildRuleGrid", () => {
  it("shows the seed rules ticked and everything else unticked", () => {
    const grid = buildRuleGrid(GROUPS, SEED_RULES);
    const ticked = grid.map((row) => row.cells.map((c) => (c.allowed ? 1 : 0)));
    // rows = from (Buyer, Seller, Sponsor, Speaker), columns = to (same order)
    expect(ticked).toEqual([
      [0, 1, 1, 1],
      [1, 0, 0, 1],
      [1, 0, 0, 0],
      [1, 1, 0, 0],
    ]);
  });

  it("agrees with isGroupPairAllowed for every ticked and unticked cell", () => {
    for (const row of buildRuleGrid(GROUPS, SEED_RULES)) {
      for (const cell of row.cells) {
        expect(cell.allowed).toBe(isGroupPairAllowed(row.from.id, cell.to.id, SEED_RULES));
      }
    }
  });

  it("is empty without groups and all unticked without rules", () => {
    expect(buildRuleGrid([], SEED_RULES)).toEqual([]);
    expect(buildRuleGrid(GROUPS, []).flatMap((r) => r.cells).some((c) => c.allowed)).toBe(false);
  });
});

describe("describeRules", () => {
  it("folds both directions together", () => {
    expect(describeRules(GROUPS, SEED_RULES)).toEqual(["Buyer ↔ Seller", "Buyer ↔ Sponsor", "Buyer ↔ Speaker", "Seller ↔ Speaker"]);
  });

  it("shows one-way rules with the sender first, and same-group rules", () => {
    const rules: GroupRule[] = [
      { fromGroupId: SPONSOR.id, toGroupId: BUYER.id },
      { fromGroupId: SPEAKER.id, toGroupId: SPEAKER.id },
    ];
    expect(describeRules(GROUPS, rules)).toEqual(["Sponsor → Buyer", "Speaker ↔ Speaker"]);
  });
});

describe("ruleStatus and isLastRule", () => {
  const people = [{ groupId: BUYER.id }, { groupId: null }, { groupId: null }];

  it("is open without rules: everyone may meet", () => {
    expect(ruleStatus([], people)).toEqual({ mode: "open" });
  });

  it("counts the rules and the people without a group once rules exist", () => {
    expect(ruleStatus(SEED_RULES, people)).toEqual({ mode: "restricted", ruleCount: 8, ungrouped: 2 });
  });

  it("knows when unticking a cell removes the last rule", () => {
    const one = [{ fromGroupId: BUYER.id, toGroupId: SELLER.id }];
    expect(isLastRule(one, BUYER.id, SELLER.id)).toBe(true);
    expect(isLastRule(one, SELLER.id, BUYER.id)).toBe(false);
    expect(isLastRule(SEED_RULES, BUYER.id, SELLER.id)).toBe(false);
  });
});

describe("liveRules and groupReach", () => {
  it("drops rules whose group no longer exists", () => {
    expect(liveRules([BUYER, SELLER], SEED_RULES)).toEqual(both(BUYER, SELLER));
  });

  it("lists who a group may request and who may request it", () => {
    const reach = groupReach(SPONSOR.id, GROUPS, SEED_RULES);
    expect(reach.canRequest.map((g) => g.name)).toEqual(["Buyer"]);
    expect(reach.canBeRequestedBy.map((g) => g.name)).toEqual(["Buyer"]);
    const open = groupReach(SPONSOR.id, GROUPS, []);
    expect(open.canRequest).toHaveLength(4);
  });
});

describe("assignments", () => {
  const rows: AssignmentRow[] = [
    { id: "c1", name: "Sample Attendee 02", email: "attendee02@example.ph", company: "Sample Payments Inc.", groupId: SELLER.id, status: "joined" },
    { id: "c2", name: "Sample Attendee 01", email: "attendee01@example.ph", company: "Sample Retail Corp", groupId: BUYER.id, status: "joined" },
    { id: "c3", name: "Sámple Attendee 11", email: "attendee11@example.ph", company: null, groupId: null, status: "invited" },
  ];

  it("filters by words in name, email or company, ignoring accents and case", () => {
    expect(filterAssignments(rows, { q: "sample attendee 11", group: "" }).map((r) => r.id)).toEqual(["c3"]);
    expect(filterAssignments(rows, { q: "PAYMENTS", group: "" }).map((r) => r.id)).toEqual(["c1"]);
    expect(filterAssignments(rows, { q: "attendee01@", group: "" }).map((r) => r.id)).toEqual(["c2"]);
  });

  it("filters by group or by no group", () => {
    expect(filterAssignments(rows, { q: "", group: "none" }).map((r) => r.id)).toEqual(["c3"]);
    expect(filterAssignments(rows, { q: "", group: BUYER.id }).map((r) => r.id)).toEqual(["c2"]);
    expect(filterAssignments(rows, { q: "", group: "" })).toHaveLength(3);
  });

  it("sorts by name and pages", () => {
    const page = pageAssignments(rows, { q: "", group: "", page: 1 });
    expect(page.items.map((r) => r.id)).toEqual(["c2", "c1", "c3"]);
    const many = Array.from({ length: ASSIGNMENT_PAGE_SIZE + 3 }, (_, i) => ({ ...rows[0], id: `x${i}`, name: `Sample ${String(i).padStart(2, "0")}` }));
    const last = pageAssignments(many, { q: "", group: "", page: 9 });
    expect(last.page).toBe(2);
    expect(last.items).toHaveLength(3);
  });

  it("counts members per group and people without one", () => {
    const counts = countByGroup(rows);
    expect(counts.get(BUYER.id)).toBe(1);
    expect(counts.get("none")).toBe(1);
    expect(countByGroup([]).get("none")).toBe(0);
  });

  it("reads the query string and drops anything unknown", () => {
    const ids = [BUYER.id];
    expect(parseAssignmentQuery({ q: "  sample ", group: BUYER.id, page: "2" }, ids)).toEqual({ q: "sample", group: BUYER.id, page: 2 });
    expect(parseAssignmentQuery({ group: "none" }, ids).group).toBe("none");
    expect(parseAssignmentQuery({ group: SELLER.id, page: "-4" }, ids)).toEqual({ q: "", group: "", page: 1 });
    expect(parseAssignmentQuery({ page: "abc", q: ["x", "y"] }, ids)).toEqual({ q: "x", group: "", page: 1 });
    expect(parseAssignmentQuery({ q: "y".repeat(300) }, ids).q).toHaveLength(100);
  });

  it("builds links that keep the event and filters", () => {
    expect(assignmentHref(EVENT, { q: "", group: "none", page: 1 })).toBe(`/organize/interests/groups?event=${EVENT}&group=none#assign`);
    expect(assignmentHref(EVENT, { q: "a b", page: 3 })).toBe(`/organize/interests/groups?event=${EVENT}&q=a+b&page=3#assign`);
  });
});

describe("inputs", () => {
  it("normalizes group names like the database", () => {
    expect(normalizeGroupName("  Media   partner ")).toBe("Media partner");
    expect(createGroupInput.parse({ eventId: EVENT, name: "  Buyer " })).toEqual({ eventId: EVENT, name: "Buyer" });
  });

  it("rejects empty and overlong names and bad ids", () => {
    expect(createGroupInput.safeParse({ eventId: EVENT, name: "   " }).success).toBe(false);
    expect(createGroupInput.safeParse({ eventId: EVENT, name: "x".repeat(101) }).success).toBe(false);
    expect(createGroupInput.safeParse({ eventId: "nope", name: "Buyer" }).success).toBe(false);
  });

  it("needs a boolean for a rule and allows clearing a group", () => {
    expect(setGroupRuleInput.safeParse({ eventId: EVENT, fromGroupId: BUYER.id, toGroupId: SELLER.id, allowed: "yes" }).success).toBe(false);
    expect(setAttendeeGroupInput.parse({ eventId: EVENT, attendeeId: BUYER.id, groupId: null }).groupId).toBeNull();
    expect(setAttendeeGroupInput.safeParse({ eventId: EVENT, attendeeId: BUYER.id }).success).toBe(false);
  });
});
