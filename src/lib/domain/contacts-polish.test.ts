import { describe, expect, it } from "vitest";

import { extractBadgeCode, formatBadgeCode, saveContactErrorMessage } from "./contacts";

/** NET-07-4: the badge code as printed under the QR, typed back in, and clearer error wording. */
const CODE = "0123456789abcdef0123456789abcdef";

describe("formatBadgeCode", () => {
  it("prints the code in eight groups of four", () => {
    expect(formatBadgeCode(CODE)).toBe("0123 4567 89ab cdef 0123 4567 89ab cdef");
  });

  it("leaves a short or empty value readable", () => {
    expect(formatBadgeCode("abcdef")).toBe("abcd ef");
    expect(formatBadgeCode("")).toBe("");
  });
});

describe("extractBadgeCode with a typed code", () => {
  it("accepts the code as printed, with spaces, dashes or line breaks, in any case", () => {
    expect(extractBadgeCode(formatBadgeCode(CODE))).toBe(CODE);
    expect(extractBadgeCode(formatBadgeCode(CODE).toUpperCase())).toBe(CODE);
    expect(extractBadgeCode("0123-4567-89ab-cdef-0123-4567-89ab-cdef")).toBe(CODE);
    expect(extractBadgeCode("0123 4567 89ab cdef\n0123 4567 89ab cdef")).toBe(CODE);
  });

  it("still rejects a code with a missing or wrong character", () => {
    expect(extractBadgeCode(formatBadgeCode(CODE.slice(1)))).toBeNull();
    expect(extractBadgeCode(`${formatBadgeCode(CODE)} 0`)).toBeNull();
    expect(extractBadgeCode(formatBadgeCode(CODE).replace("0", "g"))).toBeNull();
    expect(extractBadgeCode("0123 4567 89ab cdef 0123 4567 89ab cdef plus words")).toBeNull();
  });
});

describe("saveContactErrorMessage (NET-07-4 wording)", () => {
  it("says to check for your own badge, without mentioning blocks", () => {
    const text = saveContactErrorMessage({ code: "NW003" });
    expect(text).toBe("You cannot save this badge as a contact. Check that it is not your own badge.");
    expect(text).not.toMatch(/block/i);
  });
});
