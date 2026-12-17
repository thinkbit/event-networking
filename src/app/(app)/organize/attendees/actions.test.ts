// NET-01-3: the CSV import and join code actions check the caller on the server, validate every
// row with zod, refuse oversized files with a clear limit message and store formula cells as text.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

const requireOrganizer = vi.fn();
const loadOrganizerEvent = vi.fn();
const loadEventGroups = vi.fn();
const loadExistingEmails = vi.fn();
let db = fakeSupabase();

vi.mock("@/lib/auth/session", () => ({ requireOrganizer: () => requireOrganizer() }));
vi.mock("@/lib/organizer/events", () => ({ loadOrganizerEvent: (id: string) => loadOrganizerEvent(id) }));
vi.mock("@/lib/organizer/invites", () => ({
  loadEventGroups: (id: string) => loadEventGroups(id),
  loadExistingEmails: (id: string) => loadExistingEmails(id),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { importInvites, regenerateJoinCode } from "./actions";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const found = (role: "owner" | "admin" | "staff") => ({
  event: { id: EVENT, name: "Sample Business Expo 2026", status: "open" },
  role,
  orgName: "Sample Events PH",
});
const form = (fields: Record<string, string | File>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const THREE_ROWS = [
  "name,email,company",
  "Sample Invitee One,invitee.one@example.com,Sample Co.",
  "Sample Invitee Two,invitee.two@example.com,=HYPERLINK(\"http://example.com\")",
  "Sample Invitee Three,invitee.three@example.com,@Sample Ltd.",
].join("\n");

beforeEach(() => {
  vi.clearAllMocks();
  db = fakeSupabase();
  requireOrganizer.mockResolvedValue({ id: "b0000000-0000-4000-8000-000000000001", isOrganizer: true });
  loadOrganizerEvent.mockResolvedValue(found("owner"));
  loadEventGroups.mockResolvedValue([]);
  loadExistingEmails.mockResolvedValue([]);
  db.rpc.mockResolvedValue({ data: { submitted: 3, added: 3, skipped: 0 }, error: null });
});

describe("importInvites", () => {
  it("returns 403 and reads or writes nothing for an event outside the caller's orgs", async () => {
    loadOrganizerEvent.mockResolvedValue(null);
    const state = await importInvites({ step: "review" }, form({ eventId: EVENT, intent: "confirm", csv: THREE_ROWS }));
    expect(state.status).toBe(403);
    expect(loadExistingEmails).not.toHaveBeenCalled();
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("maps a database NW003 to 403 without the database text", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { code: "NW003", message: "not an organizer of Sample Tech Summit" } });
    const state = await importInvites({ step: "review" }, form({ eventId: EVENT, intent: "confirm", csv: THREE_ROWS }));
    expect(state.status).toBe(403);
    expect(state.error).not.toContain("Sample Tech Summit");
  });

  it("rejects a crafted 10,000-row request with the limit message and no write", async () => {
    const rows = Array.from({ length: 10_000 }, (_, i) => `Sample Person ${i},person${i}@example.com`);
    const csv = ["name,email", ...rows].join("\n");
    const state = await importInvites({ step: "review" }, form({ eventId: EVENT, intent: "confirm", csv }));
    expect(state.error).toBe("The file has 10000 rows; import at most 2000 at a time.");
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("rejects a file over 1 MB, uploaded or pasted into the hidden field", async () => {
    const big = "name,email\n" + "x".repeat(1024 * 1024);
    const viaFile = await importInvites({ step: "upload" }, form({ eventId: EVENT, file: new File([big], "big.csv", { type: "text/csv" }) }));
    const viaField = await importInvites({ step: "review" }, form({ eventId: EVENT, intent: "confirm", csv: big }));
    for (const state of [viaFile, viaField]) expect(state.error).toBe("The file is larger than 1 MB. Split it into smaller files.");
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("revalidates on confirm and sends formula cells as text", async () => {
    const state = await importInvites({ step: "review" }, form({ eventId: EVENT, intent: "confirm", csv: THREE_ROWS }));
    expect(state).toMatchObject({ step: "done", added: 3 });
    const [name, args] = db.rpc.mock.calls[0] as [string, { rows: { company: string | null }[] }];
    expect(name).toBe("import_invites");
    expect(args.rows.map((r) => r.company)).toEqual(["Sample Co.", "'=HYPERLINK(\"http://example.com\")", "'@Sample Ltd."]);
  });

  it("previews without writing", async () => {
    const state = await importInvites({ step: "upload" }, form({ eventId: EVENT, csv: THREE_ROWS }));
    expect(state.step).toBe("review");
    expect(state.report?.counts.add).toBe(3);
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe("regenerateJoinCode", () => {
  it("returns 403 with no RPC for staff", async () => {
    loadOrganizerEvent.mockResolvedValue(found("staff"));
    const state = await regenerateJoinCode({}, form({ eventId: EVENT }));
    expect(state.status).toBe(403);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("returns 403 with no RPC for an event outside the caller's orgs", async () => {
    loadOrganizerEvent.mockResolvedValue(null);
    const state = await regenerateJoinCode({}, form({ eventId: EVENT }));
    expect(state.status).toBe(403);
    expect(db.rpc).not.toHaveBeenCalled();
  });
});
