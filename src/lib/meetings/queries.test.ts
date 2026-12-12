// NET-06-5: the organizer meetings table marks the meetings an organizer booked, with one extra read
// of this page's meeting ids. A failed read leaves the table as it was.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));

import { loadMeetings } from "./queries";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const FILTERS = { day: null, status: null, location: null, group: null, page: 1 } as never;

const rpcRow = (id: string) => ({
  meeting_id: id,
  day: "2026-12-10",
  starts_at: "2026-12-10T01:00:00+00:00",
  ends_at: "2026-12-10T01:15:00+00:00",
  location_id: "91000000-0000-4000-8000-000000000001",
  location_name: "Table 1",
  status: "scheduled",
  attendee_a_id: "c0000000-0000-4000-8000-000000000001",
  attendee_a_name: "Sample Attendee 01",
  attendee_a_company: null,
  attendee_a_group: null,
  attendee_b_id: "c0000000-0000-4000-8000-000000000002",
  attendee_b_name: "Sample Attendee 02",
  attendee_b_company: null,
  attendee_b_group: null,
  booked_at: "2026-12-09T08:00:00+00:00",
  total_count: 2,
});

const M1 = "10000000-0000-4000-8000-000000000001";
const M2 = "10000000-0000-4000-8000-000000000002";

beforeEach(() => {
  db = fakeSupabase();
  db.rpc.mockResolvedValue({ data: [rpcRow(M1), rpcRow(M2)], error: null });
});

describe("loadMeetings", () => {
  it("flags only the meetings an organizer booked", async () => {
    db.tables.meetings = { data: [{ id: M2 }], error: null };
    const result = await loadMeetings(EVENT, FILTERS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.total).toBe(2);
    expect(result.rows.map((row) => [row.id, row.bookedByOrganizer ?? false])).toEqual([
      [M1, false],
      [M2, true],
    ]);
    const call = db.calls.find((c) => c.table === "meetings");
    expect(call?.args[call.chain.indexOf("in")]).toEqual(["id", [M1, M2]]);
  });

  it("still shows the table, without the label, when that read fails", async () => {
    db.tables.meetings = { data: null, error: { code: "XX000", message: "boom" } };
    const result = await loadMeetings(EVENT, FILTERS);
    expect(result.ok && result.rows.every((row) => !row.bookedByOrganizer)).toBe(true);
  });

  it("does not read meetings again for an empty page", async () => {
    db.rpc.mockResolvedValue({ data: [], error: null });
    const result = await loadMeetings(EVENT, FILTERS);
    expect(result).toEqual({ ok: true, rows: [], total: 0 });
    expect(db.calls).toHaveLength(0);
  });

  it("reports a refused call without reading anything else", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { code: "NW003", message: "x" } });
    const result = await loadMeetings(EVENT, FILTERS);
    expect(result).toMatchObject({ ok: false, forbidden: true });
    expect(db.calls).toHaveLength(0);
  });
});
