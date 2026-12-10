import { beforeEach, describe, expect, it, vi } from "vitest";

const getMyOrgs = vi.fn();
const loadOrganizerEvents = vi.fn();
const cookieValue = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});

vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: cookieValue() }) }) }));
vi.mock("@/lib/organizer/events", () => ({
  getMyOrgs: () => getMyOrgs(),
  loadOrganizerEvents: (ids: string[]) => loadOrganizerEvents(ids),
}));

import { resolveOrganizerEvent } from "./event";

const ORG1 = "a0000000-0000-4000-8000-000000000001";
const ORG2 = "a0000000-0000-4000-8000-000000000002";
const EVENT1 = "e0000000-0000-4000-8000-000000000001";
const EVENT2 = "e0000000-0000-4000-8000-000000000002";
const FOREIGN = "e0000000-0000-4000-8000-000000000099";

const event = (id: string, orgId: string, startsOn: string, status: "draft" | "open" | "closed" = "open") => ({
  id, orgId, name: id, startsOn, endsOn: startsOn, timeZone: "Asia/Manila", venue: null, description: null,
  status, createdAt: "2026-12-01T00:00:00Z", joinCode: "X", joinMode: "invite",
});

beforeEach(() => {
  vi.clearAllMocks();
  cookieValue.mockReturnValue(undefined);
  getMyOrgs.mockResolvedValue([{ orgId: ORG1, orgName: "Sample Events PH", role: "staff" }]);
  loadOrganizerEvents.mockResolvedValue([event(EVENT1, ORG1, "2026-12-10")]);
});

describe("resolveOrganizerEvent", () => {
  it("loads events only of the caller's own organizations", async () => {
    await resolveOrganizerEvent(null);
    expect(loadOrganizerEvents).toHaveBeenCalledWith([ORG1]);
  });

  it("returns the caller's role in the event's organization", async () => {
    const result = await resolveOrganizerEvent(EVENT1);
    expect(result).toMatchObject({ kind: "ok", role: "staff" });
    getMyOrgs.mockResolvedValue([{ orgId: ORG1, orgName: "Sample Events PH", role: "admin" }]);
    expect(await resolveOrganizerEvent(EVENT1)).toMatchObject({ role: "admin" });
  });

  it("answers 403 for an event that is not one of the caller's events (another organization's or unknown)", async () => {
    await expect(resolveOrganizerEvent(FOREIGN)).rejects.toThrow("NEXT_REDIRECT:/forbidden");
    await expect(resolveOrganizerEvent(EVENT2)).rejects.toThrow("NEXT_REDIRECT:/forbidden");
  });

  it("does not take the role from another organization the caller also belongs to", async () => {
    getMyOrgs.mockResolvedValue([
      { orgId: ORG1, orgName: "Sample Events PH", role: "staff" },
      { orgId: ORG2, orgName: "Other Sample Org", role: "owner" },
    ]);
    loadOrganizerEvents.mockResolvedValue([event(EVENT1, ORG1, "2026-12-10"), event(EVENT2, ORG2, "2027-03-04", "draft")]);
    expect(await resolveOrganizerEvent(EVENT1)).toMatchObject({ role: "staff" });
    expect(await resolveOrganizerEvent(EVENT2)).toMatchObject({ role: "owner" });
  });

  it("falls back to the cookie's event only when it is one of the caller's, else the soonest open event", async () => {
    loadOrganizerEvents.mockResolvedValue([event(EVENT1, ORG1, "2026-12-10"), event("e0000000-0000-4000-8000-000000000003", ORG1, "2026-12-20", "closed")]);
    cookieValue.mockReturnValue("e0000000-0000-4000-8000-000000000003");
    expect(await resolveOrganizerEvent(null)).toMatchObject({ event: { id: "e0000000-0000-4000-8000-000000000003" } });
    cookieValue.mockReturnValue(FOREIGN); // a forged cookie is ignored
    expect(await resolveOrganizerEvent(null)).toMatchObject({ event: { id: EVENT1 } });
  });

  it("reports no events when the caller's organizations have none", async () => {
    loadOrganizerEvents.mockResolvedValue([]);
    expect(await resolveOrganizerEvent(null)).toEqual({ kind: "none" });
    // ... and an explicit ?event= is not a 403 then: there is nothing to compare it with.
    expect(await resolveOrganizerEvent(EVENT1)).toEqual({ kind: "none" });
  });
});
