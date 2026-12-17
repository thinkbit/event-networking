import { describe, expect, it } from "vitest";

import { buildVCard, escapeVCardText, foldLine, vcardFilename } from "./vcard";

describe("buildVCard", () => {
  const card = buildVCard({
    name: "Sample Attendee 02",
    jobTitle: "Head of Sample Payments",
    company: "Sample Pay Co.",
    links: [
      { label: "Website", url: "https://example.ph/sample" },
      { label: "LinkedIn", url: "https://www.example.com/in/sample-02" },
    ],
  });
  const lines = card.split("\r\n");

  it("is a vCard 3.0 with CRLF line endings", () => {
    expect(lines[0]).toBe("BEGIN:VCARD");
    expect(lines[1]).toBe("VERSION:3.0");
    expect(lines[lines.length - 2]).toBe("END:VCARD");
    expect(card.endsWith("\r\n")).toBe(true);
    expect(card.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("has name, title, company and links", () => {
    expect(lines).toContain("FN:Sample Attendee 02");
    expect(lines).toContain("N:02;Sample Attendee;;;");
    expect(lines).toContain("ORG:Sample Pay Co.");
    expect(lines).toContain("TITLE:Head of Sample Payments");
    expect(lines).toContain("item1.URL:https://example.ph/sample");
    expect(lines).toContain("item1.X-ABLabel:Website");
    expect(lines).toContain("item2.URL:https://www.example.com/in/sample-02");
  });

  it("never contains an email property", () => {
    expect(card).not.toMatch(/EMAIL/i);
    expect(card).not.toContain("mailto:");
  });

  it("leaves out empty fields and keeps only the required ones for a bare name", () => {
    const bare = buildVCard({ name: "Sample Attendee 03" }).split("\r\n");
    expect(bare).toEqual(["BEGIN:VCARD", "VERSION:3.0", "N:03;Sample Attendee;;;", "FN:Sample Attendee 03", "END:VCARD", ""]);
    expect(buildVCard({ name: "Mononym", jobTitle: " ", company: "" })).toContain("N:;Mononym;;;");
  });

  it("falls back to a generic name when the name is empty", () => {
    expect(buildVCard({ name: "  " })).toContain("FN:Contact");
  });

  it("keeps only http(s) links, whatever was stored", () => {
    const out = buildVCard({
      name: "Sample Attendee 04",
      links: [
        { label: "Evil", url: "javascript:alert(1)" },
        { label: "Data", url: "data:text/html,<script>" },
        { label: "Mail", url: "mailto:sample@example.com" },
        { label: "Ok", url: "http://example.ph" },
      ],
    });
    expect(out).not.toMatch(/javascript|data:|mailto|EMAIL/i);
    expect(out).toContain("item1.URL:http://example.ph/");
    expect(out).not.toContain("item2.");
  });

  it("cannot be made to add a property through a name, title, company, label or link", () => {
    const evil = "x\r\nEMAIL:attacker@example.com\nTEL:123";
    const out = buildVCard({
      name: evil,
      jobTitle: evil,
      company: evil,
      links: [
        { label: evil, url: "https://example.ph/ok" },
        { label: "Break", url: "https://example.ph/a\r\nEMAIL:attacker@example.com" },
      ],
    });
    const props = out.split("\r\n").filter(Boolean).map((l) => l.split(/[:;]/)[0]);
    expect(props.filter((p) => /^(EMAIL|TEL)$/i.test(p))).toEqual([]);
    expect(out).toContain("\\n"); // line breaks inside a value are escaped
  });

  it("escapes commas, semicolons and backslashes in text values", () => {
    const out = buildVCard({ name: "Sample, Attendee; 05", company: "A\\B, C; D" });
    expect(out).toContain("FN:Sample\\, Attendee\\; 05");
    expect(out).toContain("ORG:A\\\\B\\, C\\; D");
  });

  it("keeps the structured fields intact when a value contains a semicolon", () => {
    const out = buildVCard({ name: "Acme; Inc Sample", company: "Acme; Inc", jobTitle: "Head; Sales" });
    const unescapedSplit = (line: string) => line.split(/(?<!\\);/);
    const lines = out.split("\r\n");
    const n = lines.find((l) => l.startsWith("N:")) ?? "";
    const org = lines.find((l) => l.startsWith("ORG:")) ?? "";
    expect(unescapedSplit(n.slice(2))).toHaveLength(5); // family;given;additional;prefix;suffix
    expect(unescapedSplit(org.slice(4))).toHaveLength(1); // one component: the semicolon is escaped
    expect(org).toBe("ORG:Acme\\; Inc");
    expect(lines).toContain("TITLE:Head\\; Sales");
  });

  it("does not include a private note or anything but the listed fields", () => {
    const out = buildVCard({ name: "Sample Attendee 06", note: "private", email: "sample@example.com" } as never);
    expect(out).not.toMatch(/private|sample@example\.com|NOTE/);
  });
});

describe("escapeVCardText", () => {
  it("escapes the special characters and line breaks", () => {
    expect(escapeVCardText("a,b;c\\d\ne\r\nf")).toBe("a\\,b\\;c\\\\d\\ne\\nf");
  });
});

describe("foldLine", () => {
  it("leaves short lines alone", () => {
    expect(foldLine("FN:Short")).toBe("FN:Short");
  });

  it("folds long lines at 75 octets and unfolding restores the text", () => {
    const line = `NOTE:${"a".repeat(200)}`;
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const [i, part] of parts.entries()) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
      if (i > 0) expect(part.startsWith(" ")).toBe(true);
    }
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });

  it("never splits a multi-byte character", () => {
    const line = `ORG:${"Ñandú 😀 ".repeat(30)}`;
    const folded = foldLine(line);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
    for (const part of folded.split("\r\n")) expect(part).not.toContain("�");
  });
});

describe("vcardFilename", () => {
  it("is ASCII, lowercase and ends in .vcf", () => {
    expect(vcardFilename("Sample Attendee 02")).toBe("sample-attendee-02.vcf");
    expect(vcardFilename("José Ñandú")).toBe("jose-nandu.vcf");
  });

  it("cannot carry quotes, slashes or line breaks into a header", () => {
    const name = vcardFilename('a"b/../c\r\nSet-Cookie: x');
    expect(name).toMatch(/^[a-z0-9-]+\.vcf$/);
  });

  it("falls back for names with no usable characters, and stays short", () => {
    expect(vcardFilename("日本語")).toBe("contact.vcf");
    expect(vcardFilename("a".repeat(200)).length).toBeLessThanOrEqual(54);
  });
});
