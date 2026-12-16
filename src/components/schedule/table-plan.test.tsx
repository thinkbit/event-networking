import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { TablePlanTable } from "./table-plan";
import {
  buildTablePlan,
  formatPlanPerson,
  pickPlanDay,
  tablePlanHref,
  tablePlanQuery,
  type PlanLocation,
  type PlanMeeting,
  type PlanSlot,
} from "@/lib/domain/table-plan";

/** NET-05-5: printable table plan per day (fake data only). */

const TZ = "Asia/Manila";
const EVENT = "e0000000-0000-4000-8000-000000000001";

const slot = (n: number, start: string, end: string): PlanSlot => ({
  id: `92000000-0000-4000-8000-00000000000${n}`,
  startsAt: `2026-12-10T${start}:00+08:00`,
  endsAt: `2026-12-10T${end}:00+08:00`,
});
const location = (n: number, patch: Partial<PlanLocation> = {}): PlanLocation => ({
  id: `91000000-0000-4000-8000-00000000000${n}`,
  name: `Table ${n}`,
  active: true,
  sortOrder: n,
  reservedGroupName: null,
  ...patch,
});

const S1 = slot(1, "09:00", "09:15");
const S2 = slot(2, "09:15", "09:30");
const T1 = location(1);
const T2 = location(2);
const BOOTH = location(5, { name: "Sponsor Booth A", reservedGroupName: "Sponsor", sortOrder: 0 });
const OLD = location(4, { name: "Table 4", active: false });

const meeting = (n: number, s: PlanSlot, l: PlanLocation, status: PlanMeeting["status"] = "scheduled"): PlanMeeting => ({
  id: `93000000-0000-4000-8000-00000000000${n}`,
  slotId: s.id,
  locationId: l.id,
  status,
  a: { name: `Sample Attendee 0${n}`, company: "Sample Retail Corp" },
  b: { name: `Sample Attendee 1${n}`, company: null },
});

describe("buildTablePlan", () => {
  // Out of order on purpose: the plan sorts slots by time and locations by sort order.
  const plan = buildTablePlan(
    [S2, S1],
    [T2, T1, BOOTH, OLD],
    [meeting(1, S1, T1), meeting(2, S1, BOOTH, "held"), meeting(3, S2, T2, "cancelled"), meeting(4, S2, OLD)],
    { timeZone: TZ },
  );

  it("lists each slot in time order with its label in the event time zone", () => {
    expect(plan.rows.map((r) => r.label)).toEqual(["09:00–09:15", "09:15–09:30"]);
  });

  it("lists every active location in its order, free or with its meeting", () => {
    expect(plan.rows[0].entries.map((e) => [e.location.name, e.meeting?.people.map((p) => p.name) ?? "free"])).toEqual([
      ["Sponsor Booth A", ["Sample Attendee 02", "Sample Attendee 12"]],
      ["Table 1", ["Sample Attendee 01", "Sample Attendee 11"]],
      ["Table 2", "free"],
    ]);
  });

  it("leaves out cancelled meetings and keeps an inactive location only while it hosts a meeting", () => {
    expect(plan.rows[1].entries.map((e) => [e.location.name, e.meeting ? e.meeting.id : "free"])).toEqual([
      ["Sponsor Booth A", "free"],
      ["Table 1", "free"],
      ["Table 2", "free"],
      ["Table 4", meeting(4, S2, OLD).id],
    ]);
    expect(plan.meetingCount).toBe(3);
    expect(plan.locationCount).toBe(3);
  });

  it("keeps the status of held and no-show meetings", () => {
    expect(plan.rows[0].entries[0].meeting?.status).toBe("held");
  });

  it("can hide free tables", () => {
    const busyOnly = buildTablePlan([S1, S2], [T1, T2, BOOTH], [meeting(1, S1, T1)], { timeZone: TZ, includeFree: false });
    expect(busyOnly.rows.map((r) => r.entries.map((e) => e.location.name))).toEqual([["Table 1"], []]);
  });

  it("never carries an email, even when a wider row is passed in", () => {
    const leaky = {
      ...meeting(1, S1, T1),
      a: { name: "Sample Attendee 01", company: null, email: "attendee01@example.ph" },
      b: { name: "Sample Attendee 02", company: null, email: "attendee02@example.ph", badge_code: "X" },
    } as PlanMeeting;
    const built = buildTablePlan([S1], [T1], [leaky], { timeZone: TZ });
    expect(JSON.stringify(built)).not.toMatch(/@|email|badge/);
    const html = renderToStaticMarkup(<TablePlanTable rows={built.rows} caption="Table plan" />);
    expect(html).not.toContain("@example");
  });
});

describe("TablePlanTable", () => {
  const plan = buildTablePlan([S1, S2], [T1, BOOTH], [meeting(1, S1, BOOTH)], { timeZone: TZ });
  const html = renderToStaticMarkup(<TablePlanTable rows={plan.rows} caption="Table plan for Sample Expo, Thu, Dec 10" />);

  it("has a caption, column headers and one row group per slot", () => {
    expect(html).toContain("Table plan for Sample Expo, Thu, Dec 10");
    expect(html.match(/<th scope="col"/g)).toHaveLength(4);
    expect(html.match(/scope="rowgroup"/g)).toHaveLength(2);
    expect(html).toContain('rowSpan="2"');
  });

  it("shows the reserved group, the people and free tables in words", () => {
    expect(html).toContain("Reserved for Sponsor");
    expect(html).toContain("Sample Attendee 01, Sample Retail Corp");
    expect(html).toContain("Free");
  });

  it("uses fixed column widths so no column is cut off on A4", () => {
    expect(html).toContain("table-fixed");
    expect(html).toContain("print:min-w-0!");
    expect(html.match(/<col /g)).toHaveLength(4);
    expect(html).toContain("break-inside-avoid");
  });

  it("says when a slot has no tables to list", () => {
    const empty = buildTablePlan([S1], [], [], { timeZone: TZ });
    expect(renderToStaticMarkup(<TablePlanTable rows={empty.rows} caption="x" />)).toContain("No meetings");
  });
});

describe("plan helpers", () => {
  it("formats a person as name and company", () => {
    expect(formatPlanPerson({ name: "Sample Attendee 01", company: "Sample Retail Corp" })).toBe("Sample Attendee 01, Sample Retail Corp");
    expect(formatPlanPerson({ name: "Sample Attendee 01", company: "  " })).toBe("Sample Attendee 01");
  });

  it("picks the requested day, else the first day with slots, else the first day", () => {
    const days = ["2026-12-10", "2026-12-11"];
    expect(pickPlanDay("2026-12-11", days, ["2026-12-10"])).toBe("2026-12-11");
    expect(pickPlanDay("2027-01-01", days, ["2026-12-11"])).toBe("2026-12-11");
    expect(pickPlanDay(null, days, [])).toBe("2026-12-10");
    expect(pickPlanDay(null, [], [])).toBeNull();
  });

  it("reads the query safely", () => {
    expect(tablePlanQuery.parse({ event: EVENT, day: "2026-12-10", free: "hide" })).toEqual({ event: EVENT, day: "2026-12-10", free: "hide" });
    expect(tablePlanQuery.parse({ event: "x", day: "2026-02-30", free: "maybe" })).toEqual({ event: null, day: null, free: "show" });
    expect(tablePlanQuery.parse({})).toMatchObject({ free: "show" });
  });

  it("builds links that keep the free-tables choice", () => {
    expect(tablePlanHref(EVENT, "2026-12-10")).toBe(`/organize/schedule/plan?event=${EVENT}&day=2026-12-10`);
    expect(tablePlanHref(EVENT, "2026-12-11", "hide")).toBe(`/organize/schedule/plan?event=${EVENT}&day=2026-12-11&free=hide`);
  });
});
