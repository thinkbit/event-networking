import { describe, expect, it } from "vitest";

import {
  attendeesCsv,
  csvHeader,
  csvRows,
  exportFilename,
  feedbackCsv,
  formatLocalDateTime,
  isExportKind,
  meetingsCsv,
  type AttendeeExportRow,
  type FeedbackExportRow,
  type MeetingExportRow,
} from "./exports";

const TZ = "Asia/Manila";

const attendee: AttendeeExportRow = {
  name: "Sample Attendee 01",
  email: "attendee01@example.ph",
  company: "Sample Retail Corp",
  job_title: "Procurement Lead",
  group_name: "Buyer",
  status: "joined",
  visibility: "everyone",
  joined_at: "2026-12-09T16:30:00+00:00", // 2026-12-10 00:30 in Manila
  time_zone: TZ,
};

const meeting: MeetingExportRow = {
  meeting_id: "10000000-0000-4000-8000-000000000001",
  day: "2026-12-10",
  starts_at: "2026-12-10T01:00:00+00:00",
  ends_at: "2026-12-10T01:15:00+00:00",
  time_zone: TZ,
  location_name: "Table 1",
  status: "held",
  source: "request",
  attendee_a_name: "Sample Attendee 01",
  attendee_a_email: "attendee01@example.ph",
  attendee_a_company: "Sample Retail Corp",
  attendee_a_group: "Buyer",
  attendee_b_name: "Sample Attendee 02",
  attendee_b_email: "attendee02@example.ph",
  attendee_b_company: null,
  attendee_b_group: "Seller",
  booked_at: "2026-12-09T08:00:00+00:00",
};

const feedback: FeedbackExportRow = {
  meeting_id: meeting.meeting_id,
  day: "2026-12-10",
  starts_at: meeting.starts_at,
  time_zone: TZ,
  location_name: "Table 1",
  meeting_status: "held",
  attendee_name: "Sample Attendee 01",
  attendee_email: "attendee01@example.ph",
  other_attendee_name: "Sample Attendee 02",
  useful: true,
  happened: false,
  note: 'Great, "very" useful',
  submitted_at: "2026-12-10T03:00:00+00:00",
};

const lines = (csv: string) => csv.split("\r\n");

describe("formatLocalDateTime", () => {
  it("writes the instant in the event time zone", () => {
    expect(formatLocalDateTime("2026-12-10T01:00:00+00:00", "Asia/Manila")).toBe("2026-12-10 09:00");
    expect(formatLocalDateTime("2026-12-10T01:00:00+00:00", "UTC")).toBe("2026-12-10 01:00");
    // 20:00 UTC is already the next day in Manila.
    expect(formatLocalDateTime("2026-12-10T20:00:00+00:00", "Asia/Manila")).toBe("2026-12-11 04:00");
  });

  it("is empty for missing or invalid values", () => {
    expect(formatLocalDateTime(null, TZ)).toBe("");
    expect(formatLocalDateTime(undefined, TZ)).toBe("");
    expect(formatLocalDateTime("not a date", TZ)).toBe("");
  });
});

describe("attendeesCsv", () => {
  it("has a header row with the time zone, and one row per attendee", () => {
    const rows = lines(attendeesCsv([attendee], TZ));
    expect(rows[0]).toBe(
      "Name,Email,Company,Job title,Group,Status,Visibility,Joined at (Asia/Manila),Time zone",
    );
    expect(rows[1]).toBe(
      "Sample Attendee 01,attendee01@example.ph,Sample Retail Corp,Procurement Lead,Buyer,joined,everyone,2026-12-10 00:30,Asia/Manila",
    );
    expect(rows[2]).toBe("");
  });

  it("leaves an invited attendee's join time and group empty", () => {
    const row = lines(attendeesCsv([{ ...attendee, status: "invited", joined_at: null, group_name: null }], TZ))[1];
    expect(row).toContain(",,invited,everyone,,Asia/Manila");
  });

  it("is just the header when there are no attendees", () => {
    expect(lines(attendeesCsv([], TZ))).toHaveLength(2);
  });

  it("neutralizes formulas typed into a profile", () => {
    const row = lines(attendeesCsv([{ ...attendee, name: "=cmd|' /C calc'!A0", company: "@evil" }], TZ))[1];
    expect(row.startsWith("'=cmd")).toBe(true);
    expect(row).toContain(",'@evil,");
  });

  it("never contains a badge code, user id or private field", () => {
    const header = lines(attendeesCsv([attendee], TZ))[0].toLowerCase();
    for (const forbidden of ["badge", "user id", "message", "note"]) expect(header).not.toContain(forbidden);
  });
});

describe("meetingsCsv", () => {
  it("writes local start and end times, the time zone, status and both attendees", () => {
    const csv = lines(meetingsCsv([meeting], TZ));
    expect(csv[0]).toContain("Start (Asia/Manila),End (Asia/Manila),Time zone");
    expect(csv[1]).toBe(
      [
        meeting.meeting_id, "2026-12-10", "2026-12-10 09:00", "2026-12-10 09:15", TZ, "Table 1", "held", "request",
        "Sample Attendee 01", "attendee01@example.ph", "Sample Retail Corp", "Buyer",
        "Sample Attendee 02", "attendee02@example.ph", "", "Seller",
        "2026-12-09 16:00",
      ].join(","),
    );
  });

  it("has as many fields in every row as in the header", () => {
    const [header, row] = lines(meetingsCsv([meeting], TZ));
    expect(row.split(",")).toHaveLength(header.split(",").length);
  });
});

describe("feedbackCsv", () => {
  it("writes yes / no for the ratings and quotes the note", () => {
    const csv = lines(feedbackCsv([feedback], TZ));
    expect(csv[0]).toBe(
      "Meeting ID,Day,Start (Asia/Manila),Time zone,Location,Meeting status,Attendee,Attendee email,Other attendee,Useful,Happened,Note,Submitted at (Asia/Manila)",
    );
    expect(csv[1]).toBe(
      `${meeting.meeting_id},2026-12-10,2026-12-10 09:00,${TZ},Table 1,held,Sample Attendee 01,attendee01@example.ph,Sample Attendee 02,yes,no,"Great, ""very"" useful",2026-12-10 11:00`,
    );
  });

  it("leaves unanswered ratings and a missing note empty", () => {
    const row = lines(feedbackCsv([{ ...feedback, useful: null, happened: null, note: null }], TZ))[1];
    expect(row).toContain("Sample Attendee 02,,,,2026-12-10 11:00");
  });
});

describe("exportFilename", () => {
  it("builds a safe name from the event name, the kind and the day", () => {
    expect(exportFilename("attendees", "Sample Business Expo 2026", "2026-12-09")).toBe(
      "sample-business-expo-2026-attendees-2026-12-09.csv",
    );
    expect(exportFilename("meetings", "Café Ñandú / Summit?", "2026-12-09")).toBe("cafe-nandu-summit-meetings-2026-12-09.csv");
  });

  it("never contains path characters and falls back for empty names or days", () => {
    const name = exportFilename("feedback", "../../etc/passwd", "2026-12-09");
    expect(name).toBe("etc-passwd-feedback-2026-12-09.csv");
    expect(exportFilename("feedback", "???", "nope")).toBe("event-feedback-export.csv");
  });
});

describe("isExportKind", () => {
  it("accepts only the three exports", () => {
    expect(isExportKind("attendees")).toBe(true);
    expect(isExportKind("meetings")).toBe(true);
    expect(isExportKind("feedback")).toBe(true);
    expect(isExportKind("messages")).toBe(false);
    expect(isExportKind("contacts")).toBe(false);
    expect(isExportKind(null)).toBe(false);
  });
});

describe("streaming form (header + rows per page)", () => {
  it("is byte for byte the whole-file CSV, for every export", () => {
    expect(csvHeader("attendees", TZ) + csvRows("attendees", [attendee, attendee], TZ)).toBe(attendeesCsv([attendee, attendee], TZ));
    expect(csvHeader("meetings", TZ) + csvRows("meetings", [meeting], TZ)).toBe(meetingsCsv([meeting], TZ));
    expect(csvHeader("feedback", TZ) + csvRows("feedback", [feedback], TZ)).toBe(feedbackCsv([feedback], TZ));
  });

  it("writes only the header when there are no rows, and nothing for an empty page", () => {
    expect(csvRows("attendees", [], TZ)).toBe("");
    expect(csvHeader("meetings", TZ)).toBe(meetingsCsv([], TZ));
    expect(csvHeader("attendees", "Asia/Tokyo")).toContain("Joined at (Asia/Tokyo)");
  });

  it("joins pages into one file with a single header", () => {
    const pageOne = csvRows("attendees", [attendee], TZ);
    const pageTwo = csvRows("attendees", [{ ...attendee, name: "Sample Attendee 02" }], TZ);
    const file = csvHeader("attendees", TZ) + pageOne + pageTwo;
    expect(file.split("\r\n")).toHaveLength(4); // header, 2 rows, trailing empty
    expect(file.match(/^Name,/gm)).toHaveLength(1);
  });
});

describe("CSV injection: cells that start with = + - @ are escaped in every export", () => {
  const FORMULAS = ["=1+1", "+1+1", "-1+1", "@SUM(1)", '=cmd|"/C calc"!A0'];

  /** Every field of a CSV text that does not itself start inside quotes after a doubled quote. */
  function dataCells(csv: string): string[] {
    const [, ...rows] = csv.split("\r\n").filter(Boolean);
    return rows.flatMap((row) => row.match(/("(?:[^"]|"")*"|[^,]*)(?=,|$)/g) ?? []);
  }

  it.each(FORMULAS)("attendees: %s typed into a name, company, job title or group", (formula) => {
    const csv = attendeesCsv([{ ...attendee, name: formula, company: formula, job_title: formula, group_name: formula }], TZ);
    const cells = dataCells(csv).map((cell) => cell.replace(/^"/, ""));
    for (const cell of cells) expect(cell).not.toMatch(/^[=+\-@]/);
    expect(csv.split("\r\n")[1]).toContain("'" + formula.slice(0, 2));
  });

  it.each(FORMULAS)("meetings: %s typed into names, companies and the location", (formula) => {
    const csv = meetingsCsv(
      [{ ...meeting, attendee_a_name: formula, attendee_b_name: formula, attendee_a_company: formula, attendee_b_company: formula, location_name: formula }],
      TZ,
    );
    for (const cell of dataCells(csv).map((c) => c.replace(/^"/, ""))) expect(cell).not.toMatch(/^[=+\-@]/);
  });

  it.each(FORMULAS)("feedback: %s typed into the note", (formula) => {
    const csv = feedbackCsv([{ ...feedback, note: formula }], TZ);
    for (const cell of dataCells(csv).map((c) => c.replace(/^"/, ""))) expect(cell).not.toMatch(/^[=+\-@]/);
    expect(csv).toContain("'" + formula.slice(0, 2));
  });

  it("keeps the text of the cell, only prefixed (nothing is lost)", () => {
    const csv = attendeesCsv([{ ...attendee, name: "=2+2" }], TZ);
    expect(csv.split("\r\n")[1].startsWith("'=2+2,")).toBe(true); // first cell of the row
  });
});
