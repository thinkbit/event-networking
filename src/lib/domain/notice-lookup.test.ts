// The ?result= banner is text from a lookup table keyed by a query-string value. A plain
// `TABLE[key]` also answers for inherited names: `?result=__proto__` returns an object (React throws
// "Objects are not valid as a React child" and the page shows its error screen) and
// `?result=constructor` renders an empty banner. noticeFor() reads own keys only.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { noticeFor } from "./meeting-requests";

const NOTICES = { sent: "Request sent.", cancelled: "Request cancelled." };

describe("noticeFor", () => {
  it("answers for the keys the page defines", () => {
    expect(noticeFor(NOTICES, "sent")).toBe("Request sent.");
  });

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "", "unknown"])("answers nothing for %j", (key) => {
    expect(noticeFor(NOTICES, key)).toBeUndefined();
  });

  it("answers nothing for a value that is not one string (repeated or missing ?result=)", () => {
    expect(noticeFor(NOTICES, ["sent", "cancelled"])).toBeUndefined();
    expect(noticeFor(NOTICES, undefined)).toBeUndefined();
  });
});

function pageFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pageFiles(path);
    return name === "page.tsx" ? [path] : [];
  });
}

describe("no page reads a result banner with a plain lookup", () => {
  const root = join(__dirname, "../../app");
  const pages = pageFiles(root);

  it("finds the pages", () => {
    expect(pages.length).toBeGreaterThan(10);
  });

  it("uses noticeFor() wherever a NOTICE(S) table is indexed", () => {
    const offenders = pages.filter((file) => /\b[A-Z_]*NOTICES?\s*\[/.test(readFileSync(file, "utf8"))).map((file) => file.slice(root.length));
    expect(offenders).toEqual([]);
  });

  it.each([
    ["(app)/profile/blocked/page.tsx", "noticeFor(NOTICES,"],
    ["(app)/organize/reports/page.tsx", "noticeFor(RESULT_NOTICE,"],
    ["(app)/requests/page.tsx", "noticeFor(NOTICES,"],
    ["(app)/agenda/page.tsx", "noticeFor(NOTICES,"],
  ])("%s reads its banner with noticeFor()", (file, call) => {
    expect(readFileSync(join(root, file), "utf8")).toContain(call);
  });
});
