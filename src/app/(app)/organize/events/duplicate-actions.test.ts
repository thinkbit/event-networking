// NET-01-5: duplicateEvent checks the caller's role on the server (owners/admins of the source
// event's org), validates the dates with zod and never calls the database for anyone else.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

const requireOrganizer = vi.fn();
const loadOrganizerEvent = vi.fn();
let db = fakeSupabase();

vi.mock("@/lib/auth/session", () => ({ requireOrganizer: () => requireOrganizer() }));
vi.mock("@/lib/organizer/events", () => ({ loadOrganizerEvent: (id: string) => loadOrganizerEvent(id) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

import { duplicateEvent } from "./duplicate-actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const COPY = "e0000000-0000-4000-8000-0000000000c1";
const found = (role: "owner" | "admin" | "staff") => ({
  event: { id: EVENT, name: "Sample Business Expo 2026", status: "open", startsOn: "2026-12-10", endsOn: "2026-12-11" },
  role,
  orgName: "Sample Events PH",
});
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const fields = { eventId: EVENT, name: "Sample Business Expo 2026 (copy)", startsOn: "2027-12-10", endsOn: "2027-12-11" };
const result = (skipped = 0) => ({
  data: { event_id: COPY, tag_categories: 2, tags: 10, groups: 4, group_rules: 8, locations: 5, windows: 2 - skipped, windows_skipped: skipped, slots: 17 },
  error: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  db = fakeSupabase();
  requireOrganizer.mockResolvedValue({ id: "b0000000-0000-4000-8000-000000000001", isOrganizer: true });
  loadOrganizerEvent.mockResolvedValue(found("owner"));
  db.rpc.mockResolvedValue(result());
});

describe("duplicateEvent", () => {
  it("returns 403 and calls nothing when staff call the action directly", async () => {
    loadOrganizerEvent.mockResolvedValue(found("staff"));
    const state = await duplicateEvent({}, form(fields));
    expect(state).toEqual({ error: "Only owners and admins can duplicate events.", status: 403 });
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it("returns 403 with the same answer for another org's event and an unknown id", async () => {
    loadOrganizerEvent.mockResolvedValue(null);
    const other = await duplicateEvent({}, form({ ...fields, eventId: "e0000000-0000-4000-8000-000000000002" }));
    const unknown = await duplicateEvent({}, form({ ...fields, eventId: "not-a-uuid" }));
    expect(other).toEqual(unknown);
    expect(other.status).toBe(403);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("maps a database NW003 (role changed meanwhile) to 403", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { code: "NW003", message: "only owners and admins duplicate events" } });
    expect(await duplicateEvent({}, form(fields))).toEqual({ error: "Only owners and admins can duplicate events.", status: 403 });
  });

  it("requires the dates and rejects reversed or crafted ones before any call", async () => {
    const blank = await duplicateEvent({}, form({ ...fields, startsOn: "", endsOn: "" }));
    expect(blank.errors).toEqual({ startsOn: "Start date is required.", endsOn: "End date is required." });
    const reversed = await duplicateEvent({}, form({ ...fields, endsOn: "2027-12-01" }));
    expect(reversed.errors?.endsOn).toBe("The end date cannot be before the start date.");
    const crafted = await duplicateEvent({}, form({ ...fields, startsOn: "2027-12-10'; drop table events; --" }));
    expect(crafted.errors?.startsOn).toBe("Start date must be a valid date.");
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("lets an admin duplicate, with the name, a slug and the new dates, then opens the copy", async () => {
    loadOrganizerEvent.mockResolvedValue(found("admin"));
    await expect(duplicateEvent({}, form(fields))).rejects.toThrow(`REDIRECT:/organize/events/${COPY}?duplicated=1`);
    expect(db.rpc).toHaveBeenCalledWith("duplicate_event", {
      source_event: EVENT,
      new_name: "Sample Business Expo 2026 (copy)",
      new_slug: "sample-business-expo-2026-copy",
      new_starts_on: "2027-12-10",
      new_ends_on: "2027-12-11",
    });
  });

  it("tells the copy how many meeting windows were left out", async () => {
    db.rpc.mockResolvedValue(result(1));
    await expect(duplicateEvent({}, form(fields))).rejects.toThrow(`REDIRECT:/organize/events/${COPY}?duplicated=1&skipped=1`);
  });

  it("never shows database text", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: 'insert into "networking.events" failed for Sample Tech Summit' } });
    const state = await duplicateEvent({}, form(fields));
    expect(state.error).toBe("Something went wrong. Please try again.");
  });
});
