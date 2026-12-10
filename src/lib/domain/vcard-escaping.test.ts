// NET-07-3: vCard escaping. A name, title, company or link label with commas, semicolons or line
// breaks must come back unchanged when the file is read, and must never add a property or break a
// structured field. The checks read the card back with a small RFC 6350 reader (unfold, split at the
// first unescaped colon or semicolon, unescape), like a contacts app does.
import { describe, expect, it } from "vitest";

import { buildVCard, escapeVCardText, vcardFilename } from "./vcard";

/** Content lines of a card: CRLF line endings, continuation lines (CRLF + one space) joined back. */
function unfold(card: string): string[] {
  return card
    .replace(/\r\n /g, "")
    .split("\r\n")
    .filter((line) => line !== "");
}

/** Splits at unescaped `separator`s (a backslash escapes the next character). */
function splitUnescaped(value: string, separator: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (char === "\\" && i + 1 < value.length) {
      current += char + value[i + 1];
      i += 1;
    } else if (char === separator) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

/** Reverses escapeVCardText. */
function unescapeText(value: string): string {
  return value.replace(/\\([\\,;nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

type Property = { name: string; value: string };

function readCard(card: string): Property[] {
  return unfold(card).map((line) => {
    const colon = line.indexOf(":");
    return { name: line.slice(0, colon).toUpperCase(), value: line.slice(colon + 1) };
  });
}

const value = (props: Property[], name: string) => props.find((p) => p.name === name)?.value ?? "";
const names = (props: Property[]) => props.map((p) => p.name);

describe("vCard escaping (NET-07-3)", () => {
  it.each([
    ["a comma", "Dela Cruz, Juan"],
    ["a semicolon", "Sample; Attendee"],
    ["a new line", "Sample\nAttendee"],
    ["a Windows new line", "Sample\r\nAttendee"],
    ["an old Mac new line", "Sample\rAttendee"],
    ["a backslash", "Sample\\Attendee"],
    ["everything at once", "Dela Cruz, Juan; Jr.\\\nSample Corp, Inc.;\r\nEMAIL:attacker@example.com"],
  ])("keeps a name with %s intact and adds no property", (_, name) => {
    const props = readCard(buildVCard({ name, jobTitle: name, company: name, links: [{ label: name, url: "https://example.ph/" }] }));
    expect(names(props)).toEqual(["BEGIN", "VERSION", "N", "FN", "ORG", "TITLE", "ITEM1.URL", "ITEM1.X-ABLABEL", "END"]);
    const expected = name.replace(/\r\n|\r/g, "\n").trim();
    expect(unescapeText(value(props, "FN"))).toBe(expected);
    expect(unescapeText(value(props, "TITLE"))).toBe(expected);
    expect(unescapeText(value(props, "ITEM1.X-ABLABEL"))).toBe(expected);
    // ORG and N are structured: the separators inside the text must not create new components.
    expect(splitUnescaped(value(props, "ORG"), ";").map(unescapeText)).toEqual([expected]);
    const n = splitUnescaped(value(props, "N"), ";");
    expect(n).toHaveLength(5); // family;given;additional;prefix;suffix
    expect(n.slice(2)).toEqual(["", "", ""]);
    expect(unescapeText(`${n[1]} ${n[0]}`.trim()).replace(/\s+/g, " ")).toBe(expected.replace(/\s+/g, " "));
  });

  it("escapes commas inside the N components, so a name part is one value, not a list", () => {
    const props = readCard(buildVCard({ name: "Juan Dela Cruz, Jr." }));
    const [family, given] = splitUnescaped(value(props, "N"), ";");
    expect(splitUnescaped(family, ",")).toHaveLength(1);
    expect(splitUnescaped(given, ",")).toHaveLength(1);
    expect(unescapeText(family)).toBe("Jr.");
    expect(unescapeText(given)).toBe("Juan Dela Cruz,");
  });

  it("treats Unicode line and paragraph separators as line breaks", () => {
    // U+2028 and U+2029 end a line for JavaScript regexes (^, $ and .), and U+0085 (NEL) too for
    // Python's splitlines(): left raw, a reader would see "EMAIL:..." as its own property.
    const name = "Sample\u2028EMAIL:a@example.com\u2029TEL:123\u0085NOTE:x";
    const card = buildVCard({ name, jobTitle: name, company: name, links: [{ label: name, url: "https://example.ph/" }] });
    expect(card).not.toMatch(/[\u0085\u2028\u2029]/);

    const unicodeLines = card
      .replace(/\r\n /g, "")
      .split(/\r\n|[\r\n\u000B\u000C\u001C-\u001E\u0085\u2028\u2029]/)
      .filter(Boolean);
    expect(unicodeLines.map((l) => l.split(/[:;]/)[0].toUpperCase())).toEqual([
      "BEGIN",
      "VERSION",
      "N",
      "FN",
      "ORG",
      "TITLE",
      "ITEM1.URL",
      "ITEM1.X-ABLABEL",
      "END",
    ]);
    expect(unescapeText(value(readCard(card), "FN"))).toBe("Sample\nEMAIL:a@example.com\nTEL:123\nNOTE:x");
  });

  it("escapeVCardText turns every kind of line break into \\n", () => {
    expect(escapeVCardText("a\u2028b\u2029c\u0085d\re\nf\r\ng")).toBe("a\\nb\\nc\\nd\\ne\\nf\\ng");
  });

  it("removes other control characters instead of writing them into the file", () => {
    const card = buildVCard({ name: "Sample\u0000\u0007\u000B\u000C\u001B\u007FAttendee" });
    expect(card).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/);
    expect(value(readCard(card), "FN")).toBe("SampleAttendee");
  });

  it("keeps an escape sequence intact when a long value is folded across lines", () => {
    // Commas from position 60 on: the fold at 75 octets lands next to an escaped comma.
    const name = `${"a".repeat(60)}${",".repeat(40)}`;
    const card = buildVCard({ name });
    for (const line of card.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(unescapeText(value(readCard(card), "FN"))).toBe(name);
  });

  it("gives an ASCII file name, whatever the name holds", () => {
    for (const name of ['Dela Cruz, "Juan"; Jr.', "Sample\r\nContent-Type: text/html", "Sample\u2028Attendee", "Ñoño Sample"]) {
      expect(vcardFilename(name)).toMatch(/^[a-z0-9-]+\.vcf$/);
    }
    expect(vcardFilename("Ñoño Sample")).toBe("nono-sample.vcf");
  });
});
