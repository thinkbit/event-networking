import { describe, expect, it } from "vitest";

import { CSV_BOM, csvCell, toCsv } from "./csv";

describe("csvCell", () => {
  it("leaves plain text alone and writes null / undefined as empty", () => {
    expect(csvCell("Sample Attendee 01")).toBe("Sample Attendee 01");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell("")).toBe("");
  });

  it("quotes fields with commas, quotes and line breaks, and doubles quotes", () => {
    expect(csvCell("Sample, Inc.")).toBe('"Sample, Inc."');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("line1\r\nline2")).toBe('"line1\r\nline2"');
  });

  it("writes numbers as they are (negative numbers are not formulas)", () => {
    expect(csvCell(12)).toBe("12");
    expect(csvCell(-3)).toBe("-3");
    expect(csvCell(Number.NaN)).toBe("");
  });

  it("neutralizes spreadsheet formulas (CSV injection)", () => {
    expect(csvCell("=HYPERLINK(\"http://example.com\")")).toBe('"\'=HYPERLINK(""http://example.com"")"');
    expect(csvCell("+639171234567")).toBe("'+639171234567");
    expect(csvCell("-1+1")).toBe("'-1+1");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\tcmd")).toBe("'\tcmd");
    expect(csvCell("\rcmd")).toBe("\"'\rcmd\"");
  });

  it("does not touch a formula character that is not the first character", () => {
    expect(csvCell("a=b")).toBe("a=b");
    expect(csvCell("name@example.ph")).toBe("name@example.ph");
  });
});

describe("toCsv", () => {
  it("writes a header row and data rows with CRLF and a trailing CRLF", () => {
    expect(toCsv(["Name", "Company"], [["Sample Attendee 01", "Sample, Inc."], ["Sample Attendee 02", null]])).toBe(
      'Name,Company\r\nSample Attendee 01,"Sample, Inc."\r\nSample Attendee 02,\r\n',
    );
  });

  it("writes only the header when there are no rows", () => {
    expect(toCsv(["A", "B"], [])).toBe("A,B\r\n");
  });

  it("rejects a row with the wrong number of fields", () => {
    expect(() => toCsv(["A", "B"], [["only one"]])).toThrow(/row 1/);
  });

  it("exports the byte order mark constant", () => {
    expect(CSV_BOM).toBe("\uFEFF");
  });
});
