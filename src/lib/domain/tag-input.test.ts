import { describe, expect, it } from "vitest";

import {
  archiveTagInput,
  createCategoryInput,
  createTagInput,
  firstIssue,
  moveInput,
  renameCategoryInput,
  renameTagInput,
  setMyTagsInput,
  tagNameSchema,
} from "./tag-input";
import {
  createGroupInput,
  deleteGroupInput,
  moveGroupInput,
  renameGroupInput,
  setAttendeeGroupInput,
  setGroupRuleInput,
} from "./groups";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const tagId = (n: number) => `d1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const many = (n: number) => Array.from({ length: n }, (_, i) => tagId(i + 1));

describe("tagNameSchema", () => {
  it("trims and collapses whitespace", () => {
    expect(tagNameSchema.parse("  Metro   Manila ")).toBe("Metro Manila");
  });

  it("rejects empty and too long names", () => {
    expect(tagNameSchema.safeParse("   ").success).toBe(false);
    expect(tagNameSchema.safeParse("x".repeat(101)).success).toBe(false);
    expect(tagNameSchema.safeParse("x".repeat(100)).success).toBe(true);
  });
});

describe("organizer inputs", () => {
  it("validates ids and names", () => {
    expect(createTagInput.safeParse({ eventId: EVENT, categoryId: tagId(1), name: "Fintech" }).success).toBe(true);
    expect(createTagInput.safeParse({ eventId: "not-an-id", categoryId: tagId(1), name: "Fintech" }).success).toBe(false);
    const parsed = renameCategoryInput.safeParse({ id: tagId(1), name: "" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed.error)).toBe("Enter a name.");
  });

  it("only accepts up/down moves", () => {
    expect(moveInput.safeParse({ id: tagId(1), direction: "up" }).success).toBe(true);
    expect(moveInput.safeParse({ id: tagId(1), direction: "left" }).success).toBe(false);
  });
});

describe("setMyTagsInput", () => {
  it("accepts up to 10 tags per kind and removes duplicates", () => {
    const parsed = setMyTagsInput.parse({
      eventId: EVENT,
      interest: [...many(10), tagId(1)],
      offer: [tagId(11)],
      seek: [],
    });
    expect(parsed.interest).toHaveLength(10);
  });

  it("rejects 11 tags of one kind with a clear message", () => {
    const parsed = setMyTagsInput.safeParse({ eventId: EVENT, interest: [], offer: many(11), seek: [] });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed.error)).toBe("You can pick at most 10 offers. Remove one first.");
  });

  it("rejects the same tag as offer and seek", () => {
    const parsed = setMyTagsInput.safeParse({ eventId: EVENT, interest: [], offer: [tagId(1)], seek: [tagId(1)] });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed.error)).toMatch(/offer or something you look for, not both/);
  });

  it("allows the same tag as interest and offer", () => {
    expect(setMyTagsInput.safeParse({ eventId: EVENT, interest: [tagId(1)], offer: [tagId(1)], seek: [] }).success).toBe(true);
  });

  it("rejects malformed tag ids", () => {
    expect(setMyTagsInput.safeParse({ eventId: EVENT, interest: ["1; drop table"], offer: [], seek: [] }).success).toBe(false);
  });
});

// NET-03-3: a hand-made request must get a plain answer, never the validation library's wording.
describe("firstIssue", () => {
  const SCHEMAS = {
    createCategoryInput,
    renameCategoryInput,
    createTagInput,
    renameTagInput,
    moveInput,
    archiveTagInput,
    setMyTagsInput,
    createGroupInput,
    renameGroupInput,
    moveGroupInput,
    deleteGroupInput,
    setGroupRuleInput,
    setAttendeeGroupInput,
  };
  const GARBAGE: unknown[] = [undefined, null, 42, "text", [], {}, { eventId: 1 }, { id: {}, direction: [], name: false }];
  const LIBRARY = /expected|received|Invalid input|Invalid option|Too small|Too big|Unrecognized/;

  it("never shows the validation library's wording, whatever the payload", () => {
    for (const [name, schema] of Object.entries(SCHEMAS)) {
      for (const input of GARBAGE) {
        const parsed = schema.safeParse(input);
        expect(parsed.success, `${name}(${JSON.stringify(input)})`).toBe(false);
        if (!parsed.success) expect(firstIssue(parsed.error), `${name}(${JSON.stringify(input)})`).not.toMatch(LIBRARY);
      }
    }
  });

  it("falls back to one plain line for a payload that is not an object", () => {
    const parsed = createCategoryInput.safeParse(undefined);
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed.error)).toBe("Check the form and try again.");
  });

  it("keeps the messages written for people", () => {
    const parsed = createCategoryInput.safeParse({ eventId: EVENT, name: "  " });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(firstIssue(parsed.error)).toBe("Enter a name.");
    const badDirection = moveInput.safeParse({ id: EVENT, direction: "left" });
    expect(badDirection.success).toBe(false);
    if (!badDirection.success) expect(firstIssue(badDirection.error)).not.toMatch(LIBRARY);
  });
});
