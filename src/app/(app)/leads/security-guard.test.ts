import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * NET-08-5 guard for the sponsor's own lead pages (outside /organize, so organize/security-guard.test.ts
 * does not scan them): the action signs the caller in before it reads anything, the export route
 * signs in and sends no sponsor id, and the page never asks for another sponsor's leads.
 */
const DIR = path.join(process.cwd(), "src/app/(app)/leads");
const read = (file: string) => readFileSync(path.join(DIR, file), "utf8");
const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("the sponsor's own lead pages", () => {
  it("the server action checks the sign-in before it reads the form or the database", () => {
    const source = read("actions.ts");
    expect(source.startsWith('"use server"')).toBe(true);
    const body = source.slice(source.indexOf("export async function setNoteShared("));
    const check = body.search(/\brequireUser\(/);
    expect(check).toBeGreaterThan(-1);
    expect(body.slice(0, check)).not.toMatch(/createClient\(|formData\.get|\.rpc\(|\.from\(/);
  });

  it("the export route signs the caller in before any database call, is POST only, and never sends a sponsor id", () => {
    const source = code("export/route.ts");
    const handler = source.slice(source.indexOf("export async function POST("));
    const check = handler.search(/getCurrentUser\(/);
    expect(check).toBeGreaterThan(-1);
    expect(handler.slice(0, check)).not.toMatch(/\.rpc\(|\.from\(|fetchPage\(|createClient\(/);
    expect(source).not.toMatch(/export async function (GET|PUT|PATCH|DELETE)\(/);
    expect(source).toMatch(/p_sponsor: null/);
    expect(source).not.toMatch(/formData\(\)[\s\S]*get\("sponsor"\)|form\.get\("sponsor"\)/);
  });

  it("the page asks for the caller's own list (no sponsor id) and prints no raw error text", () => {
    const source = code("page.tsx");
    expect(source).toMatch(/loadLeads\(event\.id, null, page\)/);
    expect(source).not.toMatch(/\b(?:error|err|e)\.(?:message|stack|details|hint)\b|SQLSTATE/);
  });
});
