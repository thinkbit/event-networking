import { describe, expect, it } from "vitest";

import {
  LAST_OWNER_MESSAGE,
  assignableOrgRoles,
  canAssignOrgRole,
  canEditEvents,
  canTransitionEventStatus,
  eventDatesError,
  eventSlug,
  isEventStatus,
  isIsoDate,
  isValidTimeZone,
  lastOwnerError,
  nextEventStatus,
  parseEventInput,
  parseOrganizerInput,
  timeZoneOptions,
} from "./events";

const valid = {
  name: "Sample Business Expo",
  startsOn: "2027-01-10",
  endsOn: "2027-01-11",
  timeZone: "Asia/Manila",
  venue: "Sample Hall A",
  description: "A sample event.",
};

describe("event status transitions", () => {
  it("allows only draft -> open and open -> closed", () => {
    expect(canTransitionEventStatus("draft", "open")).toBe(true);
    expect(canTransitionEventStatus("open", "closed")).toBe(true);
    expect(canTransitionEventStatus("draft", "closed")).toBe(false);
    expect(canTransitionEventStatus("open", "draft")).toBe(false);
    expect(canTransitionEventStatus("closed", "open")).toBe(false);
    expect(canTransitionEventStatus("closed", "draft")).toBe(false);
    expect(canTransitionEventStatus("draft", "draft")).toBe(false);
  });

  it("knows the next status", () => {
    expect(nextEventStatus("draft")).toBe("open");
    expect(nextEventStatus("open")).toBe("closed");
    expect(nextEventStatus("closed")).toBeNull();
  });

  it("recognizes statuses", () => {
    expect(isEventStatus("open")).toBe(true);
    expect(isEventStatus("archived")).toBe(false);
    expect(isEventStatus(undefined)).toBe(false);
  });
});

describe("event dates", () => {
  it("accepts real calendar dates only", () => {
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2027-02-29")).toBe(false);
    expect(isIsoDate("2027-13-01")).toBe(false);
    expect(isIsoDate("10/01/2027")).toBe(false);
    expect(isIsoDate("")).toBe(false);
  });

  it("rejects an end date before the start date and allows a one-day event", () => {
    expect(eventDatesError("2027-01-11", "2027-01-10")).toMatch(/cannot be before/);
    expect(eventDatesError("2027-01-10", "2027-01-10")).toBeNull();
    expect(eventDatesError("2027-01-10", "2027-02-01")).toBeNull();
    expect(eventDatesError("2026-12-31", "2027-01-01")).toBeNull();
  });
});

describe("time zones", () => {
  it("accepts IANA names and rejects unknown ones", () => {
    expect(isValidTimeZone("Asia/Manila")).toBe(true);
    expect(isValidTimeZone("America/Argentina/Buenos_Aires")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("+08:00")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });

  it("lists Asia/Manila first, once", () => {
    const options = timeZoneOptions();
    expect(options[0]).toBe("Asia/Manila");
    expect(options.filter((tz) => tz === "Asia/Manila")).toHaveLength(1);
  });
});

describe("parseEventInput", () => {
  it("accepts a valid event and trims fields", () => {
    const result = parseEventInput({ ...valid, name: "  Sample Business Expo  ", venue: "  " });
    expect(result).toEqual({
      ok: true,
      data: { ...valid, venue: null },
    });
  });

  it("defaults the time zone to Asia/Manila", () => {
    const result = parseEventInput({ ...valid, timeZone: "" });
    expect(result.ok && result.data.timeZone).toBe("Asia/Manila");
  });

  it("rejects a blank name", () => {
    const result = parseEventInput({ ...valid, name: "   " });
    expect(result).toEqual({ ok: false, errors: { name: "Event name is required." } });
  });

  it("rejects an end date before the start date on the end date field", () => {
    const result = parseEventInput({ ...valid, startsOn: "2027-01-11", endsOn: "2027-01-10" });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors.endsOn).toMatch(/cannot be before/);
  });

  it("rejects an unknown time zone", () => {
    const result = parseEventInput({ ...valid, timeZone: "Mars/Olympus" });
    expect(!result.ok && result.errors.timeZone).toMatch(/valid time zone/);
  });

  it("requires valid dates", () => {
    const result = parseEventInput({ ...valid, startsOn: "", endsOn: "2027-02-30" });
    expect(!result.ok && result.errors).toMatchObject({
      startsOn: "Start date is required.",
      endsOn: "End date must be a valid date.",
    });
  });

  it("limits lengths and single-line fields", () => {
    const result = parseEventInput({ ...valid, name: "x".repeat(121), venue: "Hall\nB", description: "d".repeat(5001) });
    expect(!result.ok && result.errors).toMatchObject({
      name: expect.stringMatching(/at most 120/),
      venue: expect.stringMatching(/single line/),
      description: expect.stringMatching(/at most 5000/),
    });
  });

  it("keeps line breaks in the description", () => {
    const result = parseEventInput({ ...valid, description: "Line 1\r\nLine 2" });
    expect(result.ok && result.data.description).toBe("Line 1\nLine 2");
  });
});

describe("eventSlug", () => {
  it("makes a slug that matches events_slug_format", () => {
    const format = /^[a-z0-9]+(-[a-z0-9]+)*$/;
    for (const name of ["Sample Business Expo 2027", "Café Summit!", "AI", "  ", "x".repeat(100), "Ñ--ñ"]) {
      const slug = eventSlug(name, "ab12");
      expect(slug, name).toMatch(format);
      expect(slug.length, name).toBeGreaterThanOrEqual(3);
      expect(slug.length, name).toBeLessThanOrEqual(63);
    }
    expect(eventSlug("Sample Business Expo 2027")).toBe("sample-business-expo-2027");
    expect(eventSlug("Café Summit!", "AB12")).toBe("cafe-summit-ab12");
    expect(eventSlug("AI")).toBe("event-ai");
  });
});

describe("organizer roles", () => {
  it("lets only owners and admins edit events", () => {
    expect(canEditEvents("owner")).toBe(true);
    expect(canEditEvents("admin")).toBe(true);
    expect(canEditEvents("staff")).toBe(false);
    expect(canEditEvents(null)).toBe(false);
  });

  it("keeps the owner role for owners", () => {
    expect(assignableOrgRoles("owner")).toEqual(["owner", "admin", "staff"]);
    expect(assignableOrgRoles("admin")).toEqual(["admin", "staff"]);
    expect(assignableOrgRoles("staff")).toEqual([]);
    expect(canAssignOrgRole("admin", "owner")).toBe(false);
  });

  it("refuses to remove or demote the last owner", () => {
    expect(lastOwnerError("owner", null, 1)).toBe(LAST_OWNER_MESSAGE);
    expect(lastOwnerError("owner", "admin", 1)).toBe(LAST_OWNER_MESSAGE);
    expect(lastOwnerError("owner", "owner", 1)).toBeNull();
    expect(lastOwnerError("owner", null, 2)).toBeNull();
    expect(lastOwnerError("staff", null, 1)).toBeNull();
  });

  it("validates the add-organizer form", () => {
    expect(parseOrganizerInput({ email: " Organizer@Example.com ", role: "staff" })).toEqual({
      ok: true,
      data: { email: "organizer@example.com", role: "staff" },
    });
    expect(parseOrganizerInput({ email: "not-an-email", role: "boss" })).toEqual({
      ok: false,
      errors: { email: "Enter a valid email address.", role: "Choose owner, admin or staff." },
    });
  });
});

describe("crafted event input (NET-01-3)", () => {
  it("rejects malformed and injected dates with a field message", () => {
    for (const bad of ["2027-1-5", "2027-02-30", "27-01-01", "2027-01-01T00:00", "2027-01-01' or '1'='1", "tomorrow"]) {
      const result = parseEventInput({ ...valid, startsOn: bad });
      expect(result.ok, bad).toBe(false);
      expect(!result.ok && result.errors.startsOn, bad).toBe("Start date must be a valid date.");
    }
  });

  it("rejects a time zone that is not an IANA name, including SQL-looking text", () => {
    for (const bad of ["Asia/Manila'; drop table events; --", "../../etc/passwd", "GMT+8"]) {
      expect(parseEventInput({ ...valid, timeZone: bad }).ok, bad).toBe(false);
    }
  });

  it("ignores extra fields and never trusts a status from the form", () => {
    const result = parseEventInput({ ...valid, status: "open", org_id: "x" } as unknown as Parameters<typeof parseEventInput>[0]);
    expect(result.ok && Object.keys(result.data).sort()).toEqual(["description", "endsOn", "name", "startsOn", "timeZone", "venue"]);
  });
});

