import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * NET-07-3 guard for the messaging and contacts code (src/app/(app)/messages, src/app/(app)/contacts,
 * src/components/messages, src/components/contacts, src/lib/attendee/{messages,contacts}.ts):
 *   - every server action checks the sign-in before it reads the input or the database;
 *   - the vCard route signs the caller in before it loads anything, and is GET only;
 *   - the sender of a message is never taken from the client;
 *   - contacts are never inserted or upserted from app code (the database refuses it too: only
 *     save_contact_by_badge() and the held-meeting trigger create them);
 *   - no raw error text (message, details, hint, stack) reaches a response or the screen.
 */
const ROOT = process.cwd();
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

function filesIn(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir)).flatMap((name) => {
    const rel = path.join(dir, name);
    if (statSync(path.join(ROOT, rel)).isDirectory()) return filesIn(rel);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [rel] : [];
  });
}

const MODULE_FILES = [
  ...filesIn("src/app/(app)/messages"),
  ...filesIn("src/app/(app)/contacts"),
  ...filesIn("src/components/messages"),
  ...filesIn("src/components/contacts"),
  "src/lib/attendee/messages.ts",
  "src/lib/attendee/contacts.ts",
];

/** Each exported server action, from its signature to the next export. */
function actions(file: string): { name: string; body: string }[] {
  const source = code(file);
  const starts = [...source.matchAll(/export async function (\w+)\(/g)];
  return starts.map((match, i) => ({
    name: match[1],
    body: source.slice(match.index, starts[i + 1]?.index ?? source.length),
  }));
}

describe("messaging and contacts security (NET-07-3)", () => {
  it.each(["src/app/(app)/messages/actions.ts", "src/app/(app)/contacts/actions.ts"])(
    "%s: every action checks the sign-in before it reads the input or the database",
    (file) => {
      expect(read(file).startsWith('"use server"')).toBe(true);
      const found = actions(file);
      expect(found.length).toBeGreaterThan(0);
      for (const { name, body } of found) {
        const signature = body.indexOf("{", body.indexOf(")")); // start of the function body
        const check = body.search(/await requireUser\(\)/);
        expect(check, `${name} must call requireUser()`).toBeGreaterThan(-1);
        const beforeCheck = body.slice(signature, check);
        expect(beforeCheck, `${name} works before requireUser()`).not.toMatch(
          /createClient\(|formData\.get|\.rpc\(|\.from\(|safeParse\(|myAttendeeId\(|load\w+\(|markThreadRead\(|canMessage\(/,
        );
      }
    },
  );

  it("the vCard route signs the caller in before it loads anything, and is GET only", () => {
    const source = code("src/app/(app)/contacts/[id]/vcard/route.ts");
    const handler = source.slice(source.indexOf("export async function GET("));
    const check = handler.search(/getCurrentUser\(\)/);
    expect(check).toBeGreaterThan(-1);
    expect(handler.slice(0, check)).not.toMatch(/loadContacts\(|getActiveAttendance\(|createClient\(|\.rpc\(|\.from\(/);
    expect(source).not.toMatch(/export async function (POST|PUT|PATCH|DELETE)\(/);
    expect(source).toMatch(/"Cache-Control": "no-store"/);
  });

  it("never sends a sender id: send_message derives the sender from the session", () => {
    const source = code("src/app/(app)/messages/actions.ts");
    expect(source).toMatch(/rpc\("send_message", \{ p_recipient: recipientId, p_body: body \}\)/);
    expect(source).not.toMatch(/sender_attendee_id|p_sender|senderId/);
  });

  it("never inserts or upserts contacts from app code", () => {
    const offenders = filesIn("src").filter((file) => /from\("contacts"\)\s*\.(insert|upsert)\(/.test(code(file)));
    expect(offenders).toEqual([]);
  });

  it("records a wrong badge code only after save_contact_by_badge answers NW005", () => {
    const source = code("src/app/(app)/contacts/actions.ts");
    const save = source.indexOf('rpc("save_contact_by_badge"');
    const record = source.indexOf('rpc("record_badge_failure")');
    expect(save).toBeGreaterThan(-1);
    expect(record).toBeGreaterThan(save);
    expect(source.slice(save, record)).toMatch(/error\.code === "NW005"/);
  });

  it.each(MODULE_FILES)("%s shows or returns no raw error text", (file) => {
    expect(code(file)).not.toMatch(/\b(?:error|err|e|readError)\.(?:message|stack|details|hint)\b|SQLSTATE/);
  });

  it("covers every file of the module", () => {
    expect(MODULE_FILES).toEqual(expect.arrayContaining([
      "src/app/(app)/messages/actions.ts",
      "src/app/(app)/messages/[id]/page.tsx",
      "src/app/(app)/contacts/actions.ts",
      "src/app/(app)/contacts/[id]/vcard/route.ts",
      "src/components/messages/thread-view.tsx",
      "src/components/contacts/add-contact-form.tsx",
    ]));
  });
});
