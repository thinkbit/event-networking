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
};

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
      const reads = text.match(/\.from\(\s*["'`](?:attendees|attendee_directory)["'`]\s*\)[\s\S]{0,300}?\.(?:select|update|eq|in|order)\(/g) ?? [];
      for (const read of reads) {
        const selected = read.match(/\.select\(\s*["'`]([^"'`]*)["'`]/)?.[1] ?? "";
        expect(selected, rel).not.toMatch(/\b(email|badge_code|user_id)\b/);
      }
    }
  });

  it("loads other people only from attendee_directory", () => {
    const directory = files.find((f) => f.rel === "lib/attendee/directory.ts");
    expect(directory).toBeDefined();
    expect(directory?.text).toContain('"attendee_directory"');
    expect(directory?.text).not.toMatch(/\.from\(\s*["'`]attendees["'`]\s*\)/);
  });

  it("does not use the service role key in app code", () => {
    for (const { rel, text } of files) {
      expect(text, rel).not.toMatch(/SERVICE_ROLE/i);
    }
  });
});
