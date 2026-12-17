// NET-04-3: a security check of this module's own code. Static guards (every server action checks the
// session, nothing throws raw validation errors, private tables and recommendation functions are only
// reached from server code) and the loader's behavior with bad input and with private tags.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase } from "@/test/fake-supabase";

let db = fakeSupabase();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));

import { loadRecommendations, loadSaved } from "./recommendations";

const SRC = join(__dirname, "..", "..");
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}
const files = sourceFiles(SRC).map((path) => ({ rel: relative(SRC, path), text: readFileSync(path, "utf8") }));
const moduleFiles = files.filter(
  (f) =>
    f.rel.startsWith("app/(app)/recommendations/") ||
    f.rel.startsWith("components/recommendations/") ||
    f.rel === "lib/attendee/recommendations.ts" ||
    f.rel === "lib/domain/recommendations.ts",
);

describe("recommendations module: static guards", () => {
  it("finds the module's files", () => {
    expect(moduleFiles.map((f) => f.rel)).toEqual(
      expect.arrayContaining([
        "app/(app)/recommendations/actions.ts",
        "app/(app)/recommendations/page.tsx",
        "app/(app)/recommendations/saved/page.tsx",
        "lib/attendee/recommendations.ts",
      ]),
    );
  });

  it("checks the session first in every exported server action", () => {
    const actions = moduleFiles.find((f) => f.rel === "app/(app)/recommendations/actions.ts");
    expect(actions?.text.startsWith('"use server"')).toBe(true);
    const exported = [...(actions?.text.matchAll(/export async function (\w+)\(/g) ?? [])];
    expect(exported.map((m) => m[1])).toEqual(["updateRecommendation", "restoreSkipped"]);
    for (const m of exported) {
      const body = actions!.text.slice(m.index);
      const firstAwait = body.indexOf("await ");
      expect(body.slice(firstAwait, firstAwait + 40), `${m[1]} starts with requireUser()`).toContain("requireUser()");
    }
  });

  it("exports nothing from actions.ts that is not an async server action", () => {
    const actions = moduleFiles.find((f) => f.rel === "app/(app)/recommendations/actions.ts")!;
    const exports = [...actions.text.matchAll(/^export (?!async function|type )(\w+ \w+)/gm)];
    expect(exports.map((m) => m[1])).toEqual([]);
  });

  it("validates with safeParse everywhere: a thrown ZodError would repeat the rejected input", () => {
    for (const f of moduleFiles) expect(f.text, f.rel).not.toMatch(/\.parse\(/);
  });

  it("reaches the recommendation functions and table only from server code", () => {
    // lib/organizer/matchmaking.ts (NET-04-5) calls the organizer-only preview functions; it sits behind requireOrganizer().
    const ALLOWED_SERVER = new Set([
      "app/(app)/recommendations/actions.ts",
      "lib/attendee/recommendations.ts",
      "lib/organizer/matchmaking.ts",
    ]);
    for (const f of files) {
      if (!/recommendation_candidates|saved_people|set_recommendation_action|recommendation_actions/.test(f.text)) continue;
      if (f.rel === "lib/supabase/types.ts" || f.rel === "lib/domain/recommendations.ts" || f.rel === "lib/domain/errors.ts") continue;
      expect(ALLOWED_SERVER.has(f.rel), `${f.rel} touches recommendation data`).toBe(true);
      expect(f.text, f.rel).not.toContain('"use client"');
    }
  });

  it("never imports the browser Supabase client or the service role in the module", () => {
    for (const f of moduleFiles) {
      expect(f.text, f.rel).not.toMatch(/supabase\/client/);
      expect(f.text, f.rel).not.toMatch(/SERVICE_ROLE/i);
    }
  });

  it("reads other attendees only through the RPCs and attendee_directory, never the attendees table", () => {
    for (const f of moduleFiles) expect(f.text, f.rel).not.toMatch(/\.from\(\s*["'`]attendees["'`]\s*\)/);
  });

  it("builds every page from the signed-in attendee's own active event", () => {
    for (const rel of ["app/(app)/recommendations/page.tsx", "app/(app)/recommendations/saved/page.tsx"]) {
      const text = moduleFiles.find((f) => f.rel === rel)!.text;
      expect(text, rel).toContain("getActiveAttendance()");
      expect(text, rel).not.toMatch(/searchParams|params\./); // no id from the URL decides whose list it is
    }
  });

  it("has a loading and an error state for the screens", () => {
    expect(moduleFiles.map((f) => f.rel)).toEqual(
      expect.arrayContaining(["app/(app)/recommendations/loading.tsx", "app/(app)/recommendations/error.tsx"]),
    );
  });
});

const EVENT = "e0000000-0000-4000-8000-000000000001";
const ME = "c0000000-0000-4000-8000-000000000001";
const T = (n: number) => `d1000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

function seed(rows: unknown[], mine = [{ tag_id: T(13), kind: "seek" }]) {
  db.tables.attendee_directory = { data: { id: ME, name: "Sample Attendee 01", group_id: null }, error: null };
  db.tables.attendee_tags = { data: mine, error: null };
  db.tables.group_rules = { data: [], error: null };
  db.tables.attendee_groups = { data: [], error: null };
  db.tables.tag_categories = { data: [], error: null };
  db.tables.tags = {
    data: [
      { id: T(13), name: "Payments", category_id: "x", sort_order: 1 },
      { id: T(14), name: "Cybersecurity", category_id: "x", sort_order: 2 },
      { id: T(15), name: "Data privacy", category_id: "x", sort_order: 3 },
    ],
    error: null,
  };
  db.tables.recommendation_actions = { data: null, error: null, count: 0 };
  // NET-04-5: the pins come from their own function; nobody is pinned in these tests.
  db.rpc.mockImplementation(((name: string) => ({ range: async () => ({ data: name === "featured_people" ? [] : rows, error: null }) })) as never);
}

beforeEach(() => {
  db = fakeSupabase();
});

describe("loadRecommendations / loadSaved: bad input and errors", () => {
  it("rejects a bad event id with a fixed message that does not repeat the input, before any query", async () => {
    const bad = "x'; drop table networking.attendees; --";
    const error = await loadRecommendations({ eventId: bad, attendeeId: ME }).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe("Error"); // not a ZodError
    expect((error as Error).message).toBe("Could not load your recommendations.");
    expect((error as Error).message).not.toContain("drop table");
    expect(db.calls).toHaveLength(0);
    expect(db.rpc).not.toHaveBeenCalled();

    const saved = await loadSaved({ eventId: bad, attendeeId: ME }).catch((e: Error) => e);
    expect((saved as Error).message).toBe("Could not load your recommendations.");
    expect(db.calls).toHaveLength(0);
  });

  it("throws a fixed message when the database fails, without its text", async () => {
    seed([]);
    db.rpc.mockImplementation(() => ({ range: async () => ({ data: null, error: { code: "XX000", message: "secret relation name" } }) }) as never);
    const error = await loadRecommendations({ eventId: EVENT, attendeeId: ME }).catch((e: Error) => e);
    expect((error as Error).message).toBe("Could not load your recommendations.");
  });

  it("throws when the caller's own entry cannot be read (not an attendee of that event)", async () => {
    seed([]);
    db.tables.attendee_directory = { data: null, error: null };
    await expect(loadRecommendations({ eventId: EVENT, attendeeId: ME })).rejects.toThrow("Could not load your recommendations.");
  });
});

describe("loadRecommendations: what the page can show", () => {
  const row = (extra: Record<string, unknown>) => ({
    attendee_id: "c0000000-0000-4000-8000-000000000008", name: "Sample Attendee 08", company: "Sample Security Ltd.", job_title: "Founder",
    photo_path: null, group_id: null, interest_ids: [], offer_ids: [], seek_ids: [], ...extra,
  });

  it("shows only the overlapping tags: the other tags of a candidate never reach the page data", async () => {
    // 08 offers Payments (wanted) and also Cybersecurity and Data privacy (not wanted by 01).
    seed([row({ offer_ids: [T(13), T(14), T(15)] })]);
    const data = await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    expect(data.people).toHaveLength(1);
    expect(data.people[0].reasons).toEqual(["Offers Payments, which you look for"]);
    const everything = JSON.stringify(data.people);
    expect(everything).not.toContain("Cybersecurity");
    expect(everything).not.toContain("Data privacy");
    expect(everything).not.toMatch(/d1000000/); // no tag ids either
  });

  it("flags an attendee without tags, and never recommends anyone to them", async () => {
    seed([row({ offer_ids: [T(13)] })], []);
    const data = await loadRecommendations({ eventId: EVENT, attendeeId: ME });
    expect(data.hasNoTags).toBe(true);
    expect(data.people).toEqual([]);
  });

  it("keeps a candidate the database returned only when the app's own score agrees (group rules are checked twice)", async () => {
    seed([row({ offer_ids: [T(13)], group_id: "f0000000-0000-4000-8000-000000000001" })]);
    db.tables.group_rules = { data: [{ from_group_id: "f0000000-0000-4000-8000-000000000002", to_group_id: "f0000000-0000-4000-8000-000000000003" }], error: null };
    db.tables.attendee_directory = { data: { id: ME, name: "Sample Attendee 01", group_id: "f0000000-0000-4000-8000-000000000001" }, error: null };
    expect((await loadRecommendations({ eventId: EVENT, attendeeId: ME })).people).toEqual([]);
  });

  it("returns the saved list with reasons, keeping a saved person whose match is gone", async () => {
    seed([row({ offer_ids: [T(13)] }), row({ attendee_id: "c0000000-0000-4000-8000-000000000009", name: "Sample Attendee 09", offer_ids: [T(15)] })]);
    const { people } = await loadSaved({ eventId: EVENT, attendeeId: ME });
    expect(people.map((p) => [p.name, p.reasons])).toEqual([
      ["Sample Attendee 08", ["Offers Payments, which you look for"]],
      ["Sample Attendee 09", []],
    ]);
  });
});
