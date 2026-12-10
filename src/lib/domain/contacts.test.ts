import { describe, expect, it } from "vitest";

import {
  badgeLink,
  CONTACT_NOTE_MAX_LENGTH,
  extractBadgeCode,
  normalizeNote,
  saveContactErrorMessage,
  saveContactInput,
  toContact,
  updateNoteInput,
} from "./contacts";

const CODE = "0123456789abcdef0123456789abcdef";
const ID = "a0000000-0000-4000-8000-000000000001";

describe("extractBadgeCode", () => {
  it("accepts the bare code in any case, with surrounding space", () => {
    expect(extractBadgeCode(CODE)).toBe(CODE);
    expect(extractBadgeCode(`  ${CODE.toUpperCase()}\n`)).toBe(CODE);
  });

  it("reads the code from a badge link", () => {
    expect(extractBadgeCode(`https://thinkbit-networking.netlify.app/contacts/add?code=${CODE}`)).toBe(CODE);
    expect(extractBadgeCode(`http://localhost:3000/contacts/add?x=1&code=${CODE.toUpperCase()}`)).toBe(CODE);
  });

  it("rejects anything else", () => {
    for (const value of [
      "",
      "   ",
      "abc",
      CODE.slice(1),
      `${CODE}0`,
      "g".repeat(32),
      "https://example.ph/contacts/add",
      "https://example.ph/contacts/add?code=nope",
      `javascript:alert('${CODE}')`,
      "x".repeat(5000),
    ]) {
      expect(extractBadgeCode(value), value.slice(0, 30)).toBeNull();
    }
  });
});

describe("badgeLink", () => {
  it("builds the link the QR encodes, which extractBadgeCode reads back", () => {
    const link = badgeLink("https://thinkbit-networking.netlify.app/", CODE);
    expect(link).toBe(`https://thinkbit-networking.netlify.app/contacts/add?code=${CODE}`);
    expect(extractBadgeCode(link)).toBe(CODE);
  });
});

describe("saveContactInput", () => {
  it("returns the clean code", () => {
    const ok = saveContactInput.safeParse({ code: ` ${CODE.toUpperCase()} ` });
    expect(ok.success && ok.data.code).toBe(CODE);
  });

  it("explains a code that is not one, in plain words", () => {
    for (const input of [{ code: "hello" }, { code: "" }, {}, { code: 5 }, { code: "a".repeat(30_000) }]) {
      const result = saveContactInput.safeParse(input);
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues[0].message).toMatch(/badge code/);
    }
  });
});

describe("notes", () => {
  it("trims, normalizes line breaks and removes control characters", () => {
    expect(normalizeNote("  Met at booth\r\nCall back\u0000  ")).toBe("Met at booth\nCall back");
  });

  it("treats an empty note as no note", () => {
    expect(normalizeNote("")).toBeNull();
    expect(normalizeNote(" \n\t ")).toBeNull();
    const parsed = updateNoteInput.safeParse({ contactId: ID, note: "   " });
    expect(parsed.success && parsed.data.note).toBeNull();
  });

  it("accepts up to 2,000 characters and rejects more", () => {
    expect(updateNoteInput.safeParse({ contactId: ID, note: "a".repeat(CONTACT_NOTE_MAX_LENGTH) }).success).toBe(true);
    expect(updateNoteInput.safeParse({ contactId: ID, note: "😀".repeat(CONTACT_NOTE_MAX_LENGTH) }).success).toBe(true);
    const long = updateNoteInput.safeParse({ contactId: ID, note: "a".repeat(CONTACT_NOTE_MAX_LENGTH + 1) });
    expect(long.success).toBe(false);
    if (!long.success) expect(long.error.issues[0].message).toBe("Notes can be up to 2,000 characters.");
  });

  it("keeps markup as text and needs a uuid for the contact", () => {
    const parsed = updateNoteInput.safeParse({ contactId: ID, note: "<b>hi</b>" });
    expect(parsed.success && parsed.data.note).toBe("<b>hi</b>");
    expect(updateNoteInput.safeParse({ contactId: "x", note: "ok" }).success).toBe(false);
    expect(updateNoteInput.safeParse({ contactId: ID, note: 42 }).success).toBe(false);
  });
});

describe("saveContactErrorMessage", () => {
  it("explains an unknown badge and a not-allowed save without saying why", () => {
    expect(saveContactErrorMessage({ code: "NW005" })).toMatch(/could not find that badge/);
    const blocked = saveContactErrorMessage({ code: "NW003" });
    expect(blocked).toMatch(/cannot save/);
    expect(blocked).not.toMatch(/block/i);
  });

  it("falls back to the shared messages and never leaks database text", () => {
    expect(saveContactErrorMessage({ code: "NW006" })).toMatch(/not open/);
    expect(saveContactErrorMessage({ code: "XX000", message: "select badge_code" } as { code: string })).toBe(
      "Something went wrong. Please try again.",
    );
    expect(saveContactErrorMessage(null)).toBe("Something went wrong. Please try again.");
  });
});

describe("toContact", () => {
  it("maps a row, keeping only safe links and a known source", () => {
    const contact = toContact({
      contact_id: ID,
      attendee_id: "c1",
      name: "Sample Attendee 02",
      company: "Sample Co",
      job_title: null,
      photo_path: null,
      links: [
        { label: "Site", url: "https://example.ph" },
        { label: "Evil", url: "javascript:alert(1)" },
      ],
      note: "Follow up",
      source: "meeting",
      saved_at: "2026-12-10T01:00:00Z",
    });
    expect(contact.links).toEqual([{ label: "Site", url: "https://example.ph" }]);
    expect(contact).toMatchObject({ contactId: ID, attendeeId: "c1", note: "Follow up", source: "meeting" });
    expect(toContact({ ...{ contact_id: ID, attendee_id: "c", name: "n", company: null, job_title: null, photo_path: null, links: null, note: null, saved_at: "x" }, source: "weird" }).source).toBe("qr");
  });
});
