// NET-01-3: server-side checks of the event actions. Staff and other orgs get 403 with no write;
// crafted input (bad dates, unknown status) is rejected before anything reaches the database.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

const requireOrganizer = vi.fn();
const loadMyOrgs = vi.fn();
const loadOrganizerEvent = vi.fn();
let db = fakeSupabase();

vi.mock("@/lib/auth/session", () => ({ requireOrganizer: () => requireOrganizer() }));
vi.mock("@/lib/organizer/events", () => ({
  loadMyOrgs: () => loadMyOrgs(),
  loadOrganizerEvent: (id: string) => loadOrganizerEvent(id),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

import { changeEventStatus, createEvent, updateEvent } from "./actions";

const ORG_A = "a0000000-0000-4000-8000-000000000001";
const ORG_B = "a0000000-0000-4000-8000-000000000002";
const EVENT = "e0000000-0000-4000-8000-000000000001";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const eventFields = {
  name: "Sample Trade Fair 2027",
  startsOn: "2027-03-01",
  endsOn: "2027-03-02",
  timeZone: "Asia/Manila",
  venue: "Sample Hall",
  description: "",
};
const found = (role: "owner" | "admin" | "staff", status = "draft") => ({
  event: { id: EVENT, name: "Sample Business Expo 2026", status },
  role,
  orgName: "Sample Events PH",
});

beforeEach(() => {
  vi.clearAllMocks();
  db = fakeSupabase();
  requireOrganizer.mockResolvedValue({ id: "b0000000-0000-4000-8000-000000000001", isOrganizer: true });
  loadMyOrgs.mockResolvedValue([{ orgId: ORG_A, role: "owner", name: "Sample Events PH" }]);
  loadOrganizerEvent.mockResolvedValue(found("owner"));
});

describe("createEvent", () => {
  it("returns 403 and writes nothing for staff", async () => {
    loadMyOrgs.mockResolvedValue([{ orgId: ORG_A, role: "staff", name: "Sample Events PH" }]);
    const state = await createEvent({}, form({ orgId: ORG_A, ...eventFields }));
    expect(state.status).toBe(403);
    expect(db.calls).toHaveLength(0);
  });

  it("returns 403 and writes nothing for an org the caller is not staff of", async () => {
    const state = await createEvent({}, form({ orgId: ORG_B, ...eventFields }));
    expect(state.status).toBe(403);
    expect(db.calls).toHaveLength(0);
  });

  it("rejects crafted dates on the server before any insert", async () => {
    for (const [startsOn, endsOn, field] of [
      ["2027-02-30", "2027-03-01", "startsOn"],
      ["2027-03-05", "2027-03-01", "endsOn"],
      ["'; drop table events; --", "2027-03-01", "startsOn"],
    ] as const) {
      const state = await createEvent({}, form({ orgId: ORG_A, ...eventFields, startsOn, endsOn }));
      expect(state.errors?.[field], startsOn).toBeTruthy();
      expect(state.status).toBeUndefined();
    }
    expect(db.calls).toHaveLength(0);
  });

  it("creates a draft for an owner and opens it", async () => {
    db.tables.events = { data: { id: EVENT }, error: null };
    await expect(createEvent({}, form({ orgId: ORG_A, ...eventFields }))).rejects.toThrow(`REDIRECT:/organize/events/${EVENT}?created=1`);
    expect(db.writes()).toHaveLength(1);
  });

  it("never shows the database message", async () => {
    db.tables.events = { data: null, error: { code: "XX000", message: 'relation "networking.events" broke near Sample Tech Summit' } };
    const state = await createEvent({}, form({ orgId: ORG_A, ...eventFields }));
    expect(state.error).toBe("Something went wrong. Please try again.");
  });
});

describe("updateEvent", () => {
  it("returns 403 with no update for staff", async () => {
    loadOrganizerEvent.mockResolvedValue(found("staff"));
    const state = await updateEvent({}, form({ eventId: EVENT, ...eventFields }));
    expect(state.status).toBe(403);
    expect(db.calls).toHaveLength(0);
  });

  it("returns 403 with the same message for another org's event and an unknown id", async () => {
    loadOrganizerEvent.mockResolvedValue(null);
    const other = await updateEvent({}, form({ eventId: "e0000000-0000-4000-8000-000000000002", ...eventFields }));
    const unknown = await updateEvent({}, form({ eventId: "e0000000-0000-4000-8000-0000000000ff", ...eventFields }));
    expect(other).toEqual(unknown);
    expect(other.status).toBe(403);
    expect(db.calls).toHaveLength(0);
  });

  it("rejects bad dates with field messages and no update", async () => {
    const state = await updateEvent({}, form({ eventId: EVENT, ...eventFields, endsOn: "2027-02-01" }));
    expect(state.errors?.endsOn).toBe("The end date cannot be before the start date.");
    expect(db.calls).toHaveLength(0);
  });
});

describe("changeEventStatus", () => {
  it("returns 403 with no update for staff", async () => {
    loadOrganizerEvent.mockResolvedValue(found("staff"));
    const state = await changeEventStatus({}, form({ eventId: EVENT, status: "open" }));
    expect(state.status).toBe(403);
    expect(db.calls).toHaveLength(0);
  });

  it("returns 403 for an event outside the caller's orgs", async () => {
    loadOrganizerEvent.mockResolvedValue(null);
    const state = await changeEventStatus({}, form({ eventId: EVENT, status: "open" }));
    expect(state.status).toBe(403);
    expect(db.calls).toHaveLength(0);
  });

  it("rejects skipped and unknown statuses without echoing the input", async () => {
    const skip = await changeEventStatus({}, form({ eventId: EVENT, status: "closed" }));
    expect(skip.error).toBe("A draft event cannot move to closed. Events go from draft to open to closed.");
    const crafted = await changeEventStatus({}, form({ eventId: EVENT, status: "<img src=x onerror=alert(1)>" }));
    expect(crafted.error).toBe("A draft event cannot move to that status. Events go from draft to open to closed.");
    expect(crafted.error).not.toContain("<img");
    expect(db.calls).toHaveLength(0);
  });

  it("opens a draft for an owner", async () => {
    db.tables.events = { data: [{ id: EVENT }], error: null };
    expect(await changeEventStatus({}, form({ eventId: EVENT, status: "open" }))).toEqual({ ok: true });
    expect(db.writes()).toHaveLength(1);
  });
});
