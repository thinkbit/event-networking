import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * NET-08-3 guard: a source scan, so a new server action or route under /organize cannot ship without a
 * role check, and the organizer module's pages never print raw error text. It reads the files as text
 * (the behaviour itself is tested next to each file); it fails loudly when someone adds an action that
 * forgets requireOrganizer().
 */
const ORGANIZE = path.join(process.cwd(), "src/app/(app)/organize");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const read = (file: string) => readFileSync(file, "utf8");
/** Source without comments, so a word in a comment is not mistaken for code. */
const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const rel = (file: string) => path.relative(process.cwd(), file);
const files = walk(ORGANIZE).filter((file) => !/\.test\.tsx?$/.test(file));

const ROLE_CHECK = /\b(requireOrganizer|requireRole|requireUser)\(/;

/** Bodies of the exported async functions of a "use server" file, by name. */
function exportedActions(source: string): { name: string; body: string }[] {
  const parts = source.split(/^export async function /m).slice(1);
  return parts.map((part) => ({ name: part.slice(0, part.indexOf("(")), body: part }));
}

describe("server actions under /organize", () => {
  const actionFiles = files.filter((file) => path.basename(file) === "actions.ts");

  it("finds the actions files (the scan is not silently empty)", () => {
    expect(actionFiles.length).toBeGreaterThanOrEqual(6);
    expect(actionFiles.map(rel)).toContain(rel(path.join(ORGANIZE, "meetings/actions.ts")));
  });

  for (const file of actionFiles) {
    it(`${rel(file)}: every exported action checks the role before it does anything else`, () => {
      const source = read(file);
      expect(source.startsWith('"use server"')).toBe(true);
      const actions = exportedActions(source);
      expect(actions.length).toBeGreaterThan(0);
      for (const { name, body } of actions) {
        const check = body.search(ROLE_CHECK);
        expect(check, `${name} has no role check`).toBeGreaterThan(-1);
        // Nothing that reads the request or the database may come before the check.
        const before = body.slice(0, check);
        expect(before, `${name} reads data before its role check`).not.toMatch(/createClient\(|formData\.get|\.rpc\(|\.from\(/);
      }
    });
  }
});

describe("route handlers under /organize", () => {
  const routeFiles = files.filter((file) => path.basename(file) === "route.ts");

  it("finds the export routes", () => {
    expect(routeFiles.map(rel)).toContain(rel(path.join(ORGANIZE, "meetings/export/[kind]/route.ts")));
    expect(routeFiles.map(rel)).toContain(rel(path.join(ORGANIZE, "leads/export/route.ts")));
  });

  for (const file of routeFiles) {
    it(`${rel(file)}: signs the caller in and checks the organizer role`, () => {
      const source = code(file);
      // Inside the POST handler (helpers above it only run when it calls them).
      const handler = source.slice(source.indexOf("export async function POST("));
      expect(handler).toMatch(/getCurrentUser\(|requireOrganizer\(/);
      expect(handler).toMatch(/isOrganizer|requireOrganizer\(/);
      // Reads before the sign-in check would leak data to anyone.
      const check = handler.search(/getCurrentUser\(|requireOrganizer\(/);
      expect(handler.slice(0, check)).not.toMatch(/\.rpc\(|\.from\(|fetchPage\(|createClient\(/);
      // The role check comes before the first database call.
      expect(handler.search(/found\.role|role !==/)).toBeLessThan(handler.search(/fetchPage\(|\.rpc\(/));
    });

    it(`${rel(file)}: writes are POST only (a GET or a prefetch must not write an audit row)`, () => {
      const source = read(file);
      expect(source).toMatch(/export async function POST\(/);
      expect(source).not.toMatch(/export async function (GET|PUT|PATCH|DELETE)\(/);
    });
  }
});

describe("the organizer module never prints raw error text", () => {
  const moduleFiles = [
    ...files.filter((file) => /organize\/(meetings\/|leads\/|page\.tsx)/.test(file.split(path.sep).join("/"))),
    ...walk(path.join(process.cwd(), "src/components/meetings")),
    ...walk(path.join(process.cwd(), "src/components/dashboard")),
    ...walk(path.join(process.cwd(), "src/lib/meetings")),
    ...walk(path.join(process.cwd(), "src/lib/dashboard")),
    ...walk(path.join(process.cwd(), "src/components/leads")),
    ...walk(path.join(process.cwd(), "src/lib/leads")),
  ].filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));

  it("scans the module's files", () => {
    expect(moduleFiles.length).toBeGreaterThan(12);
  });

  it("uses errorMessage() or fixed text, never .stack, .details, .hint or a raw error.message in the UI", () => {
    for (const file of moduleFiles) {
      const source = code(file);
      expect(source, rel(file)).not.toMatch(/\b(?:error|err|e)\.(?:stack|details|hint)\b|SQLSTATE/);
      // `error.message` is allowed only as a log argument in the export routes (our own short text).
      const uses = source.match(/\b(?:error|err|e)\.message\b/g) ?? [];
      if (uses.length > 0) expect(rel(file), "raw error.message outside a log call").toMatch(/(export\/\[kind\]\/route|lib\/leads\/csv-response)\.ts$/);
    }
  });

  it("error boundaries show fixed text and the error object only goes to the console", () => {
    // The meetings boundary is a thin wrapper around RouteError, which logs the error and shows only fixed text.
    const boundary = read(path.join(ORGANIZE, "meetings/error.tsx"));
    expect(boundary).toContain("RouteError");
    // Handing the object to RouteError (error={error}) is fine; rendering it or its properties is not.
    expect(boundary.replace("error={error}", "")).not.toMatch(/\{error[.}]/);
    const shared = read(path.join(process.cwd(), "src/components/error-state.tsx"));
    expect(shared).toContain("console.error(error)");
    expect(shared).not.toMatch(/\{error[.}]/);
    // The leads boundary logs the error itself and renders fixed text only.
    const leads = read(path.join(ORGANIZE, "leads/error.tsx"));
    expect(leads).toContain("console.error(error)");
    expect(leads).not.toMatch(/\{error[.}]/);
  });
});
