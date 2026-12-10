// NET-01-3: organizer role actions check the caller's role on the server. Staff and other orgs
// get 403 and nothing is written.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

const requireOrganizer = vi.fn();
const loadMyOrgs = vi.fn();
let db = fakeSupabase();

vi.mock("@/lib/auth/session", () => ({ requireOrganizer: () => requireOrganizer() }));
vi.mock("@/lib/organizer/events", () => ({ loadMyOrgs: () => loadMyOrgs() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { addOrganizer, changeOrganizerRole, removeOrganizer } from "./actions";

const ORG_A = "a0000000-0000-4000-8000-000000000001";
const ORG_B = "a0000000-0000-4000-8000-000000000002";
const ROLE_ROW = "d0000000-0000-4000-8000-000000000009";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const asRole = (role: "owner" | "admin" | "staff", orgId = ORG_A) =>
  loadMyOrgs.mockResolvedValue([{ orgId, role, name: "Sample Events PH" }]);
/** The org_roles row the row actions target, and the owner count query. */
const targetIs = (row: { org_id: string; role: string }, owners = 2) => {
  db.tables.org_roles = (chain) =>
    chain.includes("maybeSingle")
      ? { data: { id: ROLE_ROW, ...row }, error: null }
      : chain.includes("update") || chain.includes("delete")
        ? { data: [{ id: ROLE_ROW }], error: null }
        : { data: null, error: null, count: owners };
};

beforeEach(() => {
  vi.clearAllMocks();
  db = fakeSupabase();
  requireOrganizer.mockResolvedValue({ id: "b0000000-0000-4000-8000-000000000002", isOrganizer: true });
  asRole("staff");
});

describe("addOrganizer", () => {
  it("returns 403 and calls nothing for staff", async () => {
    const state = await addOrganizer({}, form({ orgId: ORG_A, email: "new.person@example.com", role: "staff" }));
    expect(state.status).toBe(403);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("returns 403 for an org the caller is not staff of", async () => {
    asRole("owner");
    const state = await addOrganizer({}, form({ orgId: ORG_B, email: "new.person@example.com", role: "admin" }));
    expect(state.status).toBe(403);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("returns 403 when an admin tries to add an owner", async () => {
    asRole("admin");
    const state = await addOrganizer({}, form({ orgId: ORG_A, email: "new.person@example.com", role: "owner" }));
    expect(state.status).toBe(403);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("validates the email and role on the server", async () => {
    asRole("owner");
    const state = await addOrganizer({}, form({ orgId: ORG_A, email: "=cmd|calc", role: "superuser" }));
    expect(state.errors?.email).toBeTruthy();
    expect(state.errors?.role).toBeTruthy();
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe("changeOrganizerRole", () => {
  it("returns 403 with no update when staff promote someone", async () => {
    targetIs({ org_id: ORG_A, role: "staff" });
    const state = await changeOrganizerRole({}, form({ roleId: ROLE_ROW, role: "admin" }));
    expect(state.status).toBe(403);
    expect(db.writes()).toHaveLength(0);
  });

  it("returns 403 for staff even when the role would not change", async () => {
    targetIs({ org_id: ORG_A, role: "admin" });
    const state = await changeOrganizerRole({}, form({ roleId: ROLE_ROW, role: "admin" }));
    expect(state.status).toBe(403);
    expect(state.ok).toBeUndefined();
  });

  it("returns 403 for a row in another org (or a hidden row)", async () => {
    asRole("owner");
    targetIs({ org_id: ORG_B, role: "staff" });
    const state = await changeOrganizerRole({}, form({ roleId: ROLE_ROW, role: "admin" }));
    expect(state.status).toBe(403);
    expect(db.writes()).toHaveLength(0);
  });

  it("lets an owner promote staff", async () => {
    asRole("owner");
    targetIs({ org_id: ORG_A, role: "staff" });
    expect(await changeOrganizerRole({}, form({ roleId: ROLE_ROW, role: "admin" }))).toEqual({ ok: true });
    expect(db.writes()).toHaveLength(1);
  });
});

describe("removeOrganizer", () => {
  it("returns 403 with no delete for staff", async () => {
    targetIs({ org_id: ORG_A, role: "staff" });
    const state = await removeOrganizer({}, form({ roleId: ROLE_ROW }));
    expect(state.status).toBe(403);
    expect(db.writes()).toHaveLength(0);
  });

  it("returns 403 when an admin removes an owner", async () => {
    asRole("admin");
    targetIs({ org_id: ORG_A, role: "owner" });
    const state = await removeOrganizer({}, form({ roleId: ROLE_ROW }));
    expect(state.status).toBe(403);
    expect(db.writes()).toHaveLength(0);
  });
});
