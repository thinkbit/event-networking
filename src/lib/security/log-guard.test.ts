import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * NET-SEC: no log line may carry an email, phone number, token or request body. The console is
 * also masked at runtime (src/instrumentation.ts), but the source must not rely on that: this
 * guard fails when a console call prints something that is likely personal data.
 */

const SRC = path.join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

/** Every `console.<level>(...)` call in a file, with its full argument text. */
export function consoleCalls(source: string): string[] {
  const calls: string[] = [];
  const start = /\bconsole\.(?:log|info|warn|error|debug|trace|dir)\s*\(/g;
  for (let m = start.exec(source); m; m = start.exec(source)) {
    let depth = 1;
    let i = start.lastIndex;
    for (; i < source.length && depth > 0; i++) {
      if (source[i] === "(") depth++;
      else if (source[i] === ")") depth--;
    }
    calls.push(source.slice(m.index, i));
  }
  return calls;
}

const isClientFile = (source: string) => /^\s*(?:\/\*[\s\S]*?\*\/\s*)?["']use client["']/.test(source);

/** Removes redactText(...) wrappers: what is inside them is masked on purpose. */
function withoutRedacted(call: string): string {
  return call.replace(/redactText\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "redactText()");
}

const FORBIDDEN = [
  { name: "an error message or stack", re: /\.(?:message|stack|details|hint)\b/ },
  { name: "form data or a request body", re: /\b(?:formData|FormData|request\.(?:json|text|formData)|req\.body|\bbody\b)/ },
  { name: "an email", re: /\bemail\b/i },
  { name: "a phone number", re: /\b(?:phone|mobile|msisdn)\b/i },
  { name: "a token, password or key", re: /\b(?:token|password|secret|apikey|api_key|badge_?code|cookie|authorization)\b/i },
  { name: "a serialized object", re: /JSON\.stringify|util\.inspect/ },
];

describe("log guard (source)", () => {
  const files = walk(SRC);
  const rel = (file: string) => path.relative(process.cwd(), file);

  it("finds the console calls it is meant to check", () => {
    const total = files.reduce((n, f) => n + consoleCalls(readFileSync(f, "utf8")).length, 0);
    expect(total).toBeGreaterThan(5);
  });

  it("server code logs fixed text, codes and error names only", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (isClientFile(source)) continue;
      for (const call of consoleCalls(source)) {
        const text = withoutRedacted(call);
        for (const { name, re } of FORBIDDEN) {
          expect(text, `${rel(file)} logs ${name}: ${call}`).not.toMatch(re);
        }
        // Handing a whole error (or any object) to the console is how messages and stacks leak.
        expect(text, `${rel(file)} logs a whole value: ${call}`).not.toMatch(/console\.\w+\(\s*(?:error|err|e|data|result|response|request|user|profile|params)\s*[,)]/);
      }
    }
  });

  it("browser error boundaries may log the error object (browser console, never the server logs), nothing else", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (!isClientFile(source)) continue;
      for (const call of consoleCalls(source)) {
        expect(call, `${rel(file)}: ${call}`).toMatch(/^console\.error\(error\)$/);
      }
    }
  });

  it("the guard itself catches a leaking log line", () => {
    const bad = [
      'console.error("sign-in failed", email);',
      "console.log(`token ${session.access_token}`);",
      "console.error(error.message);",
      "console.error(error);",
      'console.log("body", await request.text());',
      "console.info(JSON.stringify(form));",
    ];
    for (const line of bad) {
      const [call] = consoleCalls(line);
      const text = withoutRedacted(call);
      const hit =
        FORBIDDEN.some(({ re }) => re.test(text)) ||
        /console\.\w+\(\s*(?:error|err|e|data|result|response|request|user|profile|params)\s*[,)]/.test(text);
      expect(hit, line).toBe(true);
    }
    const [ok] = consoleCalls('console.error("export failed", kind, first.error.code);');
    expect(FORBIDDEN.some(({ re }) => re.test(withoutRedacted(ok)))).toBe(false);
  });
});
