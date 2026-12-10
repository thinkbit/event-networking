import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { ACTIONS, DISCOURAGED_LABELS } from "@/config/copy";

/**
 * UI consistency guards (NET-UI, see UI.md):
 *  1. brand and status colours come from the theme tokens in globals.css, never from a literal
 *  2. buttons and links use the shared action words (sentence case, no synonyms)
 *  3. nothing builds its own page title, table, select or alert when a shared component exists
 */

const SRC = path.join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const rel = (file: string) => path.relative(process.cwd(), file);
const isTest = (file: string) => /\.test\.tsx?$/.test(file);
const sources = walk(SRC).filter((f) => /\.tsx?$/.test(f) && !isTest(f));
const read = (file: string) => readFileSync(file, "utf8");

/** Drops comments so a note such as "text-white was replaced" is not a violation. */
function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function violations(files: string[], pattern: RegExp, strip = true): string[] {
  const found: string[] = [];
  for (const file of files) {
    const code = strip ? stripComments(read(file)) : read(file);
    for (const match of code.matchAll(pattern)) found.push(`${rel(file)}: ${match[0]}`);
  }
  return found;
}

const PALETTE =
  "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone";
const COLOUR_UTILITY = "bg|text|border|ring|fill|stroke|from|via|to|divide|outline|accent|caret|decoration|shadow|placeholder";

describe("colours come from the theme tokens", () => {
  it("has no hex, rgb(), hsl(), oklch() or color-mix() literal outside globals.css", () => {
    expect(violations(sources, /#[0-9a-fA-F]{3,8}\b(?![\w-])|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(|color-mix\(/g)).toEqual([]);
  });

  it("has no Tailwind palette class (bg-red-500, text-green-600 …)", () => {
    const palette = new RegExp(`\\b(?:[a-z-]+:)*(?:${COLOUR_UTILITY})-(?:${PALETTE})-\\d{2,3}(?:/\\d+)?\\b`, "g");
    expect(violations(sources, palette)).toEqual([]);
  });

  it("has no text-white, text-black, bg-white or bg-black (use foreground and overlay tokens)", () => {
    expect(violations(sources, /\b(?:[a-z-]+:)*(?:text|bg|border|ring|fill|stroke)-(?:white|black)(?:\/\d+)?\b/g)).toEqual([]);
  });

  it("has no arbitrary colour value (bg-[#fff], text-[rgb(…)]) and no inline colour style", () => {
    expect(
      violations(
        sources,
        /\b(?:bg|text|border|ring|fill|stroke|from|via|to|shadow)-\[(?:#|rgb|hsl|oklch|color:|var\(--(?!brand|primary|foreground|background|muted|accent|border|ring|card|destructive|success|warning|overlay))/g,
      ),
    ).toEqual([]);
    expect(violations(sources, /style=\{\{[^}]*\b(?:color|background(?:Color)?|borderColor|fill|stroke)\s*:/g)).toEqual([]);
  });

  it("defines the tokens the components rely on, for light and dark", () => {
    const css = read(path.join(SRC, "app/globals.css"));
    const light = css.slice(css.indexOf("\n:root {"), css.indexOf("\n.dark {"));
    const dark = css.slice(css.indexOf("\n.dark {"), css.indexOf("@theme inline"));
    for (const token of ["--brand", "--brand-foreground", "--destructive", "--destructive-foreground", "--success", "--success-foreground", "--warning", "--warning-foreground", "--overlay", "--border", "--muted-foreground"]) {
      expect(light, `${token} in :root`).toContain(`${token}:`);
      expect(dark, `${token} in .dark`).toContain(`${token}:`);
    }
  });
});

describe("wording", () => {
  /** Text of every <Button>, <button> and <Link> that is plain words (no JSX expression inside). */
  function labels(): { file: string; text: string }[] {
    const out: { file: string; text: string }[] = [];
    for (const file of sources) {
      const code = stripComments(read(file));
      for (const m of code.matchAll(/<(Button|button|Link|SubmitButton)\b[^>]*>\s*([^<>{}]+?)\s*<\/\1>/g)) {
        const text = m[2].replace(/\s+/g, " ").trim();
        if (text) out.push({ file: rel(file), text });
      }
    }
    return out;
  }

  it("does not use a discouraged synonym as a button or link label", () => {
    const bad = labels().filter(({ text }) => text in DISCOURAGED_LABELS);
    expect(bad.map((b) => `${b.file}: "${b.text}" → ${DISCOURAGED_LABELS[b.text]}`)).toEqual([]);
  });

  it("writes button and link labels in sentence case", () => {
    // Proper nouns and product names that keep their capitals.
    const allowed = new Set(["My events", "Back to My events", "Sign in with Google", "Continue with Google", "ThinkBIT"]);
    const bad = labels().filter(({ text }) => {
      if (allowed.has(text)) return false;
      const words = text.split(" ");
      // a later word that starts with a capital and is not an acronym ("CSV", "QR") or a name placeholder
      return words.slice(1).some((w) => /^[A-Z][a-z]/.test(w));
    });
    expect(bad.map((b) => `${b.file}: "${b.text}"`)).toEqual([]);
  });

  it("defines every shared action word in sentence case without a final period", () => {
    for (const [key, value] of Object.entries(ACTIONS)) {
      const words = value.replace(/…$/, "").split(" ");
      expect(value, key).not.toMatch(/\.$/);
      expect(words[0], key).toMatch(/^[A-Z]/);
      if (key !== "backToHome") expect(words.slice(1).every((w) => !/^[A-Z][a-z]/.test(w)), `${key}: ${value}`).toBe(true);
    }
  });

  it("never offers an alternative that ACTIONS already names (Cancel, Delete, Try again …)", () => {
    for (const [synonym, use] of Object.entries(DISCOURAGED_LABELS)) {
      expect(synonym, "a discouraged word cannot also be an action").not.toBe(use);
      expect(Object.values(ACTIONS)).not.toContain(synonym);
    }
  });
});

describe("shared components replace one-off markup", () => {
  const app = sources.filter((f) => rel(f).startsWith("src/app/") || rel(f).startsWith("src/components/"));
  const notShared = (file: string, ...shared: string[]) => !shared.some((s) => rel(file) === s);

  it("builds no page title by hand: every page heading is PageHeader's", () => {
    // Two screens keep their own title on purpose: /login (a centred sign-in card outside the app shell, with the
    // product name as its title) and a conversation (messages/[id]: the partner's avatar and a link to their profile).
    const OWN_TITLE = ["login/page.tsx", "messages/[id]/page.tsx"];
    const pages = walk(path.join(SRC, "app")).filter((f) => /\/page\.tsx$/.test(f) && !OWN_TITLE.some((own) => f.endsWith(own)));
    const bad = pages.filter((f) => /<h1\b/.test(stripComments(read(f))));
    expect(bad.map(rel)).toEqual([]);
  });

  it("uses NativeSelect, not a hand-styled <select>", () => {
    const bad = app.filter((f) => notShared(f, "src/components/ui/native-select.tsx") && /<select\b/.test(stripComments(read(f))));
    expect(bad.map(rel)).toEqual([]);
  });

  it("uses the shared Table, not a raw <table>", () => {
    const bad = app.filter((f) => notShared(f, "src/components/ui/table.tsx") && /<table\b/.test(stripComments(read(f))));
    expect(bad.map(rel)).toEqual([]);
  });

  it("does not call window.confirm / alert (use ConfirmDialog and toasts)", () => {
    expect(violations(app, /\bwindow\.(?:confirm|alert)\(|(?<![.\w])alert\(/g)).toEqual([]);
  });

  it("keeps the colour-scheme script and the theme toggle in the app shell", () => {
    expect(read(path.join(SRC, "app/layout.tsx"))).toContain("THEME_INIT_SCRIPT");
    expect(read(path.join(SRC, "components/app-shell/app-shell.tsx"))).toContain("ThemeToggle");
  });
});
