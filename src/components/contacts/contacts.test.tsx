import { readFileSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The server actions pull in cookies and Supabase; the markup does not need them.
vi.mock("@/app/(app)/contacts/actions", () => ({ updateContactNote: vi.fn(), saveContactByCode: vi.fn() }));

import { AddContactForm } from "./add-contact-form";
import { NoteEditor } from "./note-editor";
import { QrCode } from "./qr-code";

const CODE = "0123456789abcdef0123456789abcdef";
const ATTACK = `<script>alert("x")</script><img src=x onerror=alert(1)> **bold**`;

describe("QrCode (NET-07-2)", () => {
  const html = renderToStaticMarkup(<QrCode value={`https://example.ph/contacts/add?code=${CODE}`} label="Badge QR of Sample Attendee 01" />);

  it("is an accessible SVG image drawn from paths, with no injected HTML", () => {
    expect(html).toContain("<svg");
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Badge QR of Sample Attendee 01"');
    expect(html).toMatch(/<path d="M\d+ \d+h1v1h-1z/);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<foreignObject");
  });

  it("is dark on light whatever the theme, so it can be scanned", () => {
    // The QR uses its own tokens (no hardcoded colour); they must not change with the theme.
    expect(html).toContain("fill-qr-paper");
    expect(html).toContain("fill-qr-ink");
    const css = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    const light = css.slice(css.indexOf("\n:root {"), css.indexOf("\n.dark {"));
    const dark = css.slice(css.indexOf("\n.dark {"), css.indexOf("@theme inline"));
    const value = (block: string, token: string) => new RegExp(`${token}:\\s*([^;]+);`).exec(block)?.[1];
    for (const token of ["--qr-ink", "--qr-paper"]) {
      expect(value(light, token), `${token} in :root`).toBeTruthy();
      expect(value(dark, token), `${token} in .dark`).toBe(value(light, token));
    }
    // Black ink on white paper: ink is darker than paper.
    expect(value(light, "--qr-ink")).toBe("oklch(0 0 0)");
    expect(value(light, "--qr-paper")).toBe("oklch(1 0 0)");
  });

  it("is deterministic and depends on the value", () => {
    const again = renderToStaticMarkup(<QrCode value={`https://example.ph/contacts/add?code=${CODE}`} label="Badge QR of Sample Attendee 01" />);
    const other = renderToStaticMarkup(<QrCode value={`https://example.ph/contacts/add?code=${CODE.replace(/0/g, "1")}`} label="Badge QR of Sample Attendee 01" />);
    expect(again).toBe(html);
    expect(other).not.toBe(html);
  });

  it("has a square viewBox with the quiet zone included", () => {
    const [, w, h] = /viewBox="0 0 (\d+) (\d+)"/.exec(html) ?? [];
    expect(w).toBe(h);
    expect(Number(w)).toBeGreaterThan(8); // at least the 8 modules of border
  });
});

describe("NoteEditor", () => {
  it("shows the note as plain text", () => {
    const out = renderToStaticMarkup(<NoteEditor contactId="a0000000-0000-4000-8000-000000000001" contactName="Sample Attendee 02" initialNote={ATTACK} />);
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img src=x");
    expect(out).toContain("&lt;script&gt;");
    expect(out).toContain("whitespace-pre-wrap");
    expect(out).toContain("Edit note");
  });

  it("invites a first note and says only you can see it", () => {
    const out = renderToStaticMarkup(<NoteEditor contactId="a0000000-0000-4000-8000-000000000001" contactName="Sample Attendee 02" initialNote={null} />);
    expect(out).toContain("No note yet. Only you can see notes.");
    expect(out).toContain("Add note");
  });
});

describe("AddContactForm", () => {
  it("has a labelled code field, prefilled from a scanned link, and a save button", () => {
    const out = renderToStaticMarkup(<AddContactForm defaultCode={CODE} />);
    expect(out).toContain('for="badge-code"');
    expect(out).toContain("Badge code or link");
    expect(out).toContain(`value="${CODE}"`);
    expect(out).toContain("Save contact");
  });

  it("is empty when there is no scanned code", () => {
    expect(renderToStaticMarkup(<AddContactForm defaultCode="" />)).toContain('value=""');
  });
});
