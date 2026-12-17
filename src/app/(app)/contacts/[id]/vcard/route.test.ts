import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const getActiveAttendance = vi.fn();
const loadContacts = vi.fn();

vi.mock("@/lib/auth/session", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/lib/attendee/attendance", () => ({ getActiveAttendance: () => getActiveAttendance() }));
vi.mock("@/lib/attendee/contacts", () => ({ loadContacts: (id: string) => loadContacts(id) }));

import { GET } from "./route";

const ID = "c0000000-0000-4000-8000-000000000002";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const call = (id: string) => GET(new Request("http://localhost/contacts/x/vcard"), ctx(id));

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue({ id: "u1" });
  getActiveAttendance.mockReset().mockResolvedValue({ active: { event: { id: "e1" } }, all: [] });
  loadContacts.mockReset().mockResolvedValue([
    {
      contactId: "k1",
      attendeeId: ID,
      name: "Sample Attendee 02",
      company: "Sample Pay Co.",
      jobTitle: "Head of Sample Payments",
      photoPath: null,
      links: [{ label: "Website", url: "https://example.ph/sample" }],
      note: "Private note about pricing",
      source: "meeting",
      savedAt: "2026-12-10T01:00:00Z",
    },
  ]);
});

describe("GET /contacts/<id>/vcard (NET-07-2)", () => {
  it("downloads a vCard with name, title, company and links, and nothing else", async () => {
    const res = await call(ID);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/vcard; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="sample-attendee-02.vcf"');
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.text();
    expect(body).toContain("FN:Sample Attendee 02");
    expect(body).toContain("TITLE:Head of Sample Payments");
    expect(body).toContain("ORG:Sample Pay Co.");
    expect(body).toContain("item1.URL:https://example.ph/sample");
    expect(body).not.toMatch(/EMAIL|@/i);
    expect(body).not.toContain("Private note");
    expect(loadContacts).toHaveBeenCalledWith("e1");
  });

  it("is 401 when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await call(ID)).status).toBe(401);
    expect(loadContacts).not.toHaveBeenCalled();
  });

  it("is 404 for an id that is not a uuid, not a contact of the caller, or without an event", async () => {
    expect((await call("not-a-uuid")).status).toBe(404);
    expect((await call("c0000000-0000-4000-8000-000000000003")).status).toBe(404);
    getActiveAttendance.mockResolvedValue({ active: null, all: [] });
    expect((await call(ID)).status).toBe(404);
  });

  it("is a plain 500 when the contacts cannot be loaded, without details", async () => {
    loadContacts.mockRejectedValue(new Error("select * from networking.contacts failed"));
    const res = await call(ID);
    expect(res.status).toBe(500);
    expect(await res.text()).toBe("The download failed. Please try again.");
  });
});
