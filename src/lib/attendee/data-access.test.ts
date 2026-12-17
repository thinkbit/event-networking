import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// NET-02-3: profile and directory queries must go through the attendee_directory view (or a
// function that applies visibility and blocks). The `attendees` table holds emails and badge
// codes, so app code may read it only for the signed-in user's OWN rows and only the columns
// listed here. A new direct read has to be added to this list on purpose, with a reviewer's eyes on it.
const SRC = join(__dirname, "..", "..");

const OWN_ROW_ACCESS: Record<string, number> = {
  // path relative to src/ -> number of .from("attendees") calls allowed
  "app/(app)/event-actions.ts": 1, // own row after join_event()
  "app/(app)/profile/actions.ts": 4, // own profile update (profile, photo, visibility)
  "lib/attendee/attendance.ts": 1, // own joined rows (by user_id)
  "lib/interests/context.ts": 1, // own joined rows (id, event_id)
  // Organizer side (NET-01-2): the invite list needs emails. RLS limits these reads to the event's
  // managers, and every caller sits behind requireOrganizer() (checked below).
  "lib/organizer/invites.ts": 2,
  // NET-02-5: the report review queue needs the names of the reporter and the reported person
  // (no email: the select list is checked below). Organizer-only like invites.ts.
  "lib/organizer/reports.ts": 1,
  // NET-03-2: Groups & rules lists the event's attendees (name, email, company, group) so
  // organizers can put each one in a group, and its action updates only group_id. Organizer-only.
  "lib/organizer/groups.ts": 1,
  "app/(app)/organize/interests/groups/actions.ts": 1,
};

/** Files that may select email because only organizers reach them. */
const ORGANIZER_ONLY = new Set(["lib/organizer/invites.ts", "lib/organizer/reports.ts", "lib/organizer/groups.ts"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const files = sourceFiles(SRC).map((path) => ({ rel: relative(SRC, path), text: readFileSync(path, "utf8") }));

describe("attendee data access", () => {
  it("reads the attendees table only where it is allowed to", () => {
    const found: Record<string, number> = {};
    for (const { rel, text } of files) {
      const count = (text.match(/\.from\(\s*["'`]attendees["'`]\s*\)/g) ?? []).length;
      if (count > 0) found[rel] = count;
    }
    expect(found).toEqual(OWN_ROW_ACCESS);
  });

  it("never selects email, badge code or user id from the attendees table or the directory", () => {
    for (const { rel, text } of files) {
      const reads = text.match(/\.from\(\s*["'`](?:attendees|attendee_directory|directory_listing)["'`]\s*\)[\s\S]{0,300}?\.(?:select|update|eq|in|order)\(/g) ?? [];
      for (const read of reads) {
        const selected = read.match(/\.select\(\s*["'`]([^"'`]*)["'`]/)?.[1] ?? "";
        if (ORGANIZER_ONLY.has(rel)) {
          expect(selected, rel).not.toMatch(/\b(badge_code|user_id)\b/);
        } else {
          expect(selected, rel).not.toMatch(/\b(email|badge_code|user_id)\b/);
        }
      }
    }
  });

  it("never selects email from the report queue reader", () => {
    const reader = files.find((f) => f.rel === "lib/organizer/reports.ts");
    expect(reader).toBeDefined();
    for (const select of reader!.text.match(/\.select\(\s*["'`][^"'`]*["'`]/g) ?? []) {
      expect(select).not.toMatch(/\b(email|badge_code|user_id)\b/);
    }
  });

  it("loads other people only from attendee_directory", () => {
    const directory = files.find((f) => f.rel === "lib/attendee/directory.ts");
    expect(directory).toBeDefined();
    expect(directory?.text).toContain('"attendee_directory"');
    expect(directory?.text).not.toMatch(/\.from\(\s*["'`]attendees["'`]\s*\)/);
  });

  // Bug #92: a hidden attendee must be gone from the directory and its search for everyone but
  // organizers, also for people who share a meeting with them. attendee_directory still returns
  // those meeting partners (agenda, chat, profile from a meeting need them), so the list must read
  // directory_listing (networking.can_list_attendee), which leaves them out.
  it("lists and searches the directory from directory_listing, so hidden people stay out", () => {
    const directory = files.find((f) => f.rel === "lib/attendee/directory.ts");
    const loadDirectory = directory?.text.match(/export async function loadDirectory[\s\S]*?\n}\n/)?.[0] ?? "";
    expect(loadDirectory).toContain('.from("directory_listing")');
    expect(loadDirectory).not.toContain('"attendee_directory"');
    for (const { rel, text } of files) {
      if (/\.from\(\s*["'`]directory_listing["'`]\s*\)/.test(text)) expect(rel).toBe("lib/attendee/directory.ts");
    }
  });

  it("keeps every organizer-only reader behind requireOrganizer", () => {
    const layout = files.find((f) => f.rel === "app/(app)/organize/layout.tsx");
    expect(layout?.text).toContain("requireOrganizer()");
    for (const rel of ORGANIZER_ONLY) {
      const importName = rel.replace(/\.ts$/, "");
      const callers = files.filter((f) => f.rel !== rel && f.text.includes(`@/${importName}`));
      expect(callers.length, rel).toBeGreaterThan(0);
      // Pages are covered by organize/layout.tsx; server actions must check themselves.
      for (const caller of callers) {
        expect(caller.rel, `${rel} is imported outside organize/`).toMatch(/^app\/\(app\)\/organize\//);
        if (/(^|\/)actions\.tsx?$/.test(caller.rel)) expect(caller.text, caller.rel).toContain("requireOrganizer()");
      }
    }
  });

  it("does not use the service role key in app code", () => {
    for (const { rel, text } of files) {
      expect(text, rel).not.toMatch(/SERVICE_ROLE/i);
    }
  });
});
