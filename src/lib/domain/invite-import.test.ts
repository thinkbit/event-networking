import { describe, expect, it } from "vitest";

import {
  buildImportReport,
  csvSafeText,
  describeImportRow,
  looksLikeFormula,
  countInvites,
  filterInvites,
  isValidInviteEmail,
  mapHeader,
  parseCsv,
  parseInviteQuery,
  parseInviteStatusFilter,
  type InviteListItem,
} from "./invite-import";

const groups = [
  { id: "g-buyer", name: "Buyer" },
  { id: "g-seller", name: "Seller" },
];

describe("parseCsv", () => {
  it("parses quoted fields, escaped quotes, CRLF, BOM and blank lines", () => {
    const text = '﻿name,email,company\r\n"Sample, Person","a@example.com","Sample ""Q"" Co."\r\n\r\nB,b@example.com,\n';
    expect(parseCsv(text)).toEqual([
      ["name", "email", "company"],
      ["Sample, Person", "a@example.com", 'Sample "Q" Co.'],
      ["B", "b@example.com", ""],
    ]);
  });

  it("keeps line breaks inside quotes and handles a missing final newline", () => {
    expect(parseCsv('a,"line 1\nline 2"\nx,y')).toEqual([
      ["a", "line 1\nline 2"],
      ["x", "y"],
    ]);
  });

  it("throws on an unterminated quote", () => {
    expect(() => parseCsv('a,"b\n')).toThrow();
  });
});

describe("mapHeader", () => {
  it("maps known headers in any order and case", () => {
    expect(mapHeader(["Email Address", "Full Name", "Organization", "Attendee_Group"])).toEqual({
      ok: true,
      columns: { email: 0, name: 1, company: 2, group: 3 },
    });
  });

  it("requires name and email", () => {
    const result = mapHeader(["company", "group"]);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/missing: name, email/);
  });
});

describe("isValidInviteEmail", () => {
  it("accepts normal addresses and rejects malformed ones", () => {
    expect(isValidInviteEmail("sample.person@example.ph")).toBe(true);
    for (const bad of ["", "no-at-sign", "a@b", "a b@example.com", "@example.com"]) {
      expect(isValidInviteEmail(bad), bad).toBe(false);
    }
  });
});

describe("buildImportReport", () => {
  const csv = [
    "name,email,company,group",
    "Sample One,One@Example.com,Sample Co.,buyer",
    "Sample Two,two@example.com,,",
    "Sample One Again,one@example.com,,",
    "Sample Existing,existing@example.com,,",
    "Sample Bad,not-an-email,,",
    "Sample Unknown,unknown@example.com,,Press",
    ",noname@example.com,,",
  ].join("\n");

  it("reports rows to add, duplicates, invalid emails, unknown groups and other problems", () => {
    const result = buildImportReport(csv, { groups, existingEmails: ["EXISTING@example.com"] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { counts, rows, toAdd } = result.report;
    expect(counts).toEqual({ total: 7, add: 2, duplicate: 2, invalid_email: 1, unknown_group: 1, invalid: 1 });
    expect(toAdd).toEqual([
      { name: "Sample One", email: "one@example.com", company: "Sample Co.", groupId: "g-buyer" },
      { name: "Sample Two", email: "two@example.com", company: null, groupId: null },
    ]);
    expect(rows.map((r) => [r.line, r.status])).toEqual([
      [2, "add"],
      [3, "add"],
      [4, "duplicate"],
      [5, "duplicate"],
      [6, "invalid_email"],
      [7, "unknown_group"],
      [8, "invalid"],
    ]);
    expect(rows[2].message).toMatch(/earlier row/);
    expect(rows[3].message).toMatch(/already on the event/);
  });

  it("adds nobody when every email is already in the event (same file twice)", () => {
    const first = buildImportReport(csv, { groups, existingEmails: [] });
    const added = first.ok ? first.report.toAdd.map((r) => r.email) : [];
    const second = buildImportReport(csv, { groups, existingEmails: added });
    expect(second.ok && second.report.counts.add).toBe(0);
    expect(second.ok && second.report.toAdd).toEqual([]);
  });

  it("rejects empty files, missing headers, header-only files and too many rows", () => {
    expect(buildImportReport("", { groups, existingEmails: [] })).toEqual({ ok: false, error: "The file is empty." });
    expect(buildImportReport("company\nX", { groups, existingEmails: [] }).ok).toBe(false);
    expect(buildImportReport("name,email\n", { groups, existingEmails: [] })).toMatchObject({ ok: false, error: expect.stringMatching(/no attendee rows/) });
    const many = ["name,email", ...Array.from({ length: 2001 }, (_, i) => `P${i},p${i}@example.com`)].join("\n");
    expect(buildImportReport(many, { groups, existingEmails: [] })).toMatchObject({ ok: false, error: expect.stringMatching(/at most 2000/) });
    expect(buildImportReport('name,email\n"open', { groups, existingEmails: [] })).toMatchObject({ ok: false, error: expect.stringMatching(/not a valid CSV/) });
  });

  it("works without the optional company and group columns", () => {
    const result = buildImportReport("email,name\nsolo@example.com,Sample Solo", { groups: [], existingEmails: [] });
    expect(result.ok && result.report.toAdd).toEqual([{ name: "Sample Solo", email: "solo@example.com", company: null, groupId: null }]);
  });
});

describe("invite list", () => {
  const items: InviteListItem[] = [
    { id: "1", name: "Sample Attendee 01", email: "attendee01@example.ph", company: "Acme Sample", groupName: "Buyer", status: "joined" },
    { id: "2", name: "Sample Attendee 02", email: "attendee02@example.ph", company: null, groupName: null, status: "invited" },
    { id: "3", name: "Sample Removed", email: "removed@example.ph", company: "Acme Sample", groupName: null, status: "removed" },
  ];

  it("counts invited and joined (removed excluded)", () => {
    expect(countInvites(items)).toEqual({ all: 2, invited: 1, joined: 1 });
  });

  it("searches name, email and company case-insensitively and filters by status", () => {
    expect(filterInvites(items, "ACME", "all").map((i) => i.id)).toEqual(["1"]);
    expect(filterInvites(items, "attendee02@", "all").map((i) => i.id)).toEqual(["2"]);
    expect(filterInvites(items, "sample attendee", "invited").map((i) => i.id)).toEqual(["2"]);
    expect(filterInvites(items, "", "joined").map((i) => i.id)).toEqual(["1"]);
    expect(filterInvites(items, "nobody", "all")).toEqual([]);
  });

  it("parses query params defensively", () => {
    expect(parseInviteStatusFilter("joined")).toBe("joined");
    expect(parseInviteStatusFilter("removed")).toBe("all");
    expect(parseInviteStatusFilter(["joined"])).toBe("all");
    expect(parseInviteQuery("  acme ")).toBe("acme");
    expect(parseInviteQuery("x".repeat(150))).toHaveLength(100);
    expect(parseInviteQuery(undefined)).toBe("");
  });
});

describe("CSV rows: blank, malformed, duplicate (NET-01-3)", () => {
  const ctx = { groups, existingEmails: [] as string[] };

  it("skips blank lines and all-blank spreadsheet rows, and keeps the real line numbers", () => {
    const csv = ["name,email,notes", "", "Sample A,a@example.com,", ",,", "   ,  ,", 'Sample B,b@example.com,"note line 1\nnote line 2"', "Sample C,c@example.com,"].join("\n");
    const result = buildImportReport(csv, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.counts.total).toBe(3);
    // Line 6 holds the quoted line break, so Sample C is on line 8.
    expect(result.report.rows.map((r) => [r.line, r.status])).toEqual([
      [3, "add"],
      [6, "add"],
      [8, "add"],
    ]);
  });

  it("reports malformed rows instead of crashing", () => {
    const csv = ["name,email,company,group", "Only A Name", "Sample Tab,tab@example.com,Sample\tCo,", `${"x".repeat(201)},long@example.com,,`, "Sample Long Co,longco@example.com," + "c".repeat(201) + ","].join("\n");
    const result = buildImportReport(csv, ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.rows.map((r) => [r.line, r.status, r.message])).toEqual([
      [2, "invalid_email", "email is missing"],
      [3, "invalid", "company has characters that are not allowed"],
      [4, "invalid", "name must be at most 200 characters"],
      [5, "invalid", "company must be at most 200 characters"],
    ]);
    expect(result.report.toAdd).toEqual([]);
  });

  it("treats emails that differ only in case or spaces as duplicates", () => {
    const csv = ["name,email", "Sample A,a@example.com", "Sample A2, A@Example.COM ", "Sample B,b@example.com"].join("\n");
    const result = buildImportReport(csv, { groups, existingEmails: [" B@EXAMPLE.com"] });
    expect(result.ok && result.report.rows.map((r) => r.status)).toEqual(["add", "duplicate", "duplicate"]);
  });

  it("rejects a 10,000-row file with a clear limit message", () => {
    const csv = ["name,email", ...Array.from({ length: 10_000 }, (_, i) => `P${i},p${i}@example.com`)].join("\n");
    expect(buildImportReport(csv, ctx)).toEqual({
      ok: false,
      error: "The file has 10000 rows; import at most 2000 at a time.",
    });
  });

  it("rejects a file over 1 MB with a clear limit message", () => {
    const csv = "name,email\n" + `Sample,big@example.com,${"x".repeat(1024 * 1024)}`;
    expect(buildImportReport(csv, ctx)).toEqual({ ok: false, error: "The file is larger than 1 MB. Split it into smaller files." });
  });
});

describe("formula cells (CSV injection)", () => {
  it("stores name and company cells starting with =, +, - or @ as text", () => {
    const csv = [
      "name,email,company",
      '"=HYPERLINK(""http://example.com"")",f1@example.com,+1-555',
      "-Sample Minus,f2@example.com,@Sample Co.",
      "Sample Plain,f3@example.com,Sample = Co.",
    ].join("\n");
    const result = buildImportReport(csv, { groups, existingEmails: [] });
    expect(result.ok && result.report.toAdd).toEqual([
      { name: `'=HYPERLINK("http://example.com")`, email: "f1@example.com", company: "'+1-555", groupId: null },
      { name: "'-Sample Minus", email: "f2@example.com", company: "'@Sample Co.", groupId: null },
      { name: "Sample Plain", email: "f3@example.com", company: "Sample = Co.", groupId: null },
    ]);
  });

  it("refuses emails that start like a formula", () => {
    const result = buildImportReport("name,email\nSample X,=cmd@example.com\nSample Y,+y@example.com", { groups, existingEmails: [] });
    expect(result.ok && result.report.rows.map((r) => [r.status, r.message])).toEqual([
      ["invalid_email", "email cannot start with =, +, - or @"],
      ["invalid_email", "email cannot start with =, +, - or @"],
    ]);
  });

  it("csvSafeText and looksLikeFormula", () => {
    expect(csvSafeText("=1+1")).toBe("'=1+1");
    expect(csvSafeText("\tx")).toBe("'\tx");
    expect(csvSafeText("Sample")).toBe("Sample");
    expect(looksLikeFormula("a=b")).toBe(false);
  });
});

describe("describeImportRow (plain words, names the row)", () => {
  const ctx = { groups, existingEmails: ["taken@example.com"] };
  const csv = [
    "name,email,company,group",
    "Sample A,a@example.com,,",
    "Sample B,,,",
    "Sample C,not-an-email,,",
    ",d@example.com,,",
    "Sample E,e@example.com,,Investor",
    "Sample F,taken@example.com,,",
    "Sample G,a@example.com,,",
  ].join("\n");

  it('says "Row 3: email is missing" and names every other problem the same way', () => {
    const result = buildImportReport(csv, ctx);
    expect(result.ok && result.report.rows.filter((r) => r.status !== "add").map(describeImportRow)).toEqual([
      "Row 3: email is missing",
      "Row 4: email is not valid",
      "Row 5: name is missing",
      'Row 6: no attendee group called "Investor" in this event',
      "Row 7: this email is already on the event's list",
      "Row 8: this email repeats an earlier row in the file",
    ]);
  });

  it("uses the real file line when blank lines and multi-line cells come before the row", () => {
    const text = 'name,email,notes\n\nSample M,m@example.com,"two\nlines"\nSample Late,\n';
    const result = buildImportReport(text, ctx);
    expect(result.ok && result.report.rows.filter((r) => r.status !== "add").map(describeImportRow)).toEqual(["Row 5: email is missing"]);
  });

  it("falls back to a generic sentence when no message is set", () => {
    expect(describeImportRow({ line: 9 })).toBe("Row 9: this row cannot be added");
  });
});
