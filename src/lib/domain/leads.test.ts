import { describe, expect, it } from "vitest";

import { CSV_BOM } from "./csv";
import {
  isSponsorGroupName,
  leadsCsv,
  leadsCsvHeader,
  leadsCsvRows,
  leadsFilename,
  leadsHref,
  parseLeadRows,
  parseLeadsQuery,
  parseSponsorSummaries,
  sponsorLabel,
  type LeadExportRow,
} from "./leads";

const ID = "c0000000-0000-4000-8000-000000000003";
const EVENT = "e0000000-0000-4000-8000-000000000001";

describe("isSponsorGroupName (mirrors networking._is_sponsor_group)", () => {
  it("accepts Sponsor(s) and Exhibitor(s) in any case, ignoring spaces", () => {
    for (const name of ["Sponsor", "sponsors", " EXHIBITOR ", "Exhibitors"]) expect(isSponsorGroupName(name), name).toBe(true);
  });
  it("rejects other groups, no group and an empty name", () => {
    for (const name of ["Buyer", "Gold Partners", "Sponsored", "", null, undefined]) expect(isSponsorGroupName(name), String(name)).toBe(false);
  });
});

describe("parseLeadRows", () => {
  const row = { lead_id: ID, name: "Sample Attendee 03", job_title: "Buyer", company: "Sample Co.", met_via: "scanned", shared_note: null, total: 2 };

  it("maps rows and takes the total from the first row (bigint may arrive as a string)", () => {
    const parsed = parseLeadRows([row, { ...row, total: "2", met_via: "both", shared_note: "Call back." }]);
    expect(parsed.total).toBe(2);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[1]).toEqual({ id: ID, name: "Sample Attendee 03", jobTitle: "Buyer", company: "Sample Co.", metVia: "both", sharedNote: "Call back." });
  });
  it("an empty page has total 0", () => {
    expect(parseLeadRows([])).toEqual({ rows: [], total: 0 });
  });
  it("rejects unexpected data instead of showing it", () => {
    expect(() => parseLeadRows([{ ...row, met_via: "stalked" }])).toThrow();
    expect(() => parseLeadRows([{ ...row, lead_id: "nope" }])).toThrow();
    expect(() => parseLeadRows("x")).toThrow();
  });
  it("drops unknown columns such as an email that might one day be added to the RPC", () => {
    const parsed = parseLeadRows([{ ...row, email: "attendee03@example.ph" }]);
    expect(JSON.stringify(parsed)).not.toContain("example.ph");
  });
});

describe("parseSponsorSummaries", () => {
  it("maps the counts", () => {
    const [s] = parseSponsorSummaries([
      { sponsor_id: ID, name: "Sample Attendee 05", company: "Sample Cloud Sponsor", group_name: "Sponsor", leads: 3, scanned: 2, met: 1, shared_notes: "1" },
    ]);
    expect(s).toEqual({ id: ID, name: "Sample Attendee 05", company: "Sample Cloud Sponsor", groupName: "Sponsor", leads: 3, scanned: 2, met: 1, sharedNotes: 1 });
    expect(sponsorLabel(s)).toBe("Sample Cloud Sponsor");
    expect(sponsorLabel({ name: "Sample Attendee 10", company: "  " })).toBe("Sample Attendee 10");
  });
});

describe("parseLeadsQuery and leadsHref", () => {
  it("accepts a uuid event and a page, ignores bad values", () => {
    expect(parseLeadsQuery({ event: EVENT.toUpperCase(), page: "3" })).toEqual({ eventId: EVENT, page: 3 });
    expect(parseLeadsQuery({ event: "nope", page: "0" })).toEqual({ eventId: null, page: 1 });
    expect(parseLeadsQuery({ event: [EVENT], page: "-2" })).toEqual({ eventId: null, page: 1 });
    expect(parseLeadsQuery({})).toEqual({ eventId: null, page: 1 });
  });
  it("builds the report link", () => {
    expect(leadsHref(EVENT, ID)).toBe(`/organize/leads/${ID}?event=${EVENT}`);
    expect(leadsHref(EVENT, ID, 2)).toBe(`/organize/leads/${ID}?event=${EVENT}&page=2`);
  });
});

describe("lead CSV", () => {
  const rows: LeadExportRow[] = [
    { name: "Sample Attendee 03", job_title: "Procurement Lead", company: "Sample Retail Corp", met_via: "scanned", shared_note: "Interested; send pricing." },
    { name: "Sample Attendee 04", job_title: null, company: null, met_via: "both", shared_note: null },
    { name: "=HYPERLINK(\"x\")", job_title: "+1", company: "@home", met_via: "meeting", shared_note: "Line one\nLine \"two\"" },
  ];

  it("has exactly name, job title, company, how met and shared note: no email column", () => {
    const [header] = leadsCsv(rows).split("\r\n");
    expect(header).toBe("Name,Job title,Company,How met,Shared note");
    expect(header).not.toMatch(/mail/i);
  });
  it("writes the notes that are in the rows and empty cells for the rest", () => {
    const lines = leadsCsv(rows).split("\r\n");
    expect(lines[1]).toBe("Sample Attendee 03,Procurement Lead,Sample Retail Corp,Scanned,Interested; send pricing.");
    expect(lines[2]).toBe("Sample Attendee 04,,,Scanned and met,");
  });
  it("neutralizes spreadsheet formulas and quotes line breaks", () => {
    const csv = leadsCsv(rows);
    expect(csv).toContain(`"'=HYPERLINK(""x"")",'+1,'@home,Met (meeting held),"Line one\nLine ""two"""`);
  });
  it("the streamed form is byte for byte the whole file, and an empty list still has its header", () => {
    expect(leadsCsvHeader() + leadsCsvRows(rows)).toBe(leadsCsv(rows));
    expect(leadsCsvHeader() + leadsCsvRows([])).toBe("Name,Job title,Company,How met,Shared note\r\n");
    expect(CSV_BOM).toBe("﻿");
  });
});

describe("leadsFilename", () => {
  it("is safe ASCII with the event, the sponsor and the day", () => {
    expect(leadsFilename("Sample Business Expo 2026", "Sample Cloud Sponsor", "2026-12-09")).toBe(
      "sample-business-expo-2026-leads-sample-cloud-sponsor-2026-12-09.csv",
    );
  });
  it("never lets a path or odd characters through", () => {
    const name = leadsFilename("../../etc/passwd \"x\"", "Ñandú/Café\r\n", "bad day");
    expect(name).toMatch(/^[a-z0-9.-]+$/);
    expect(name).toBe("etc-passwd-x-leads-nandu-cafe-export.csv");
    expect(leadsFilename("", "", "2026-12-09")).toBe("event-leads-sponsor-2026-12-09.csv");
  });
});
