import { describe, expect, it } from "vitest";

import nextConfig from "../../../next.config";
import {
  BASELINE_CSP,
  HSTS_VALUE,
  STATIC_SECURITY_HEADERS,
  applySecurityHeaders,
  buildCsp,
  createNonce,
  forbidsFraming,
  originOf,
} from "./headers";

function directive(csp: string, name: string): string[] {
  const found = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `) || d === name);
  return found ? found.split(/\s+/).slice(1) : [];
}

describe("createNonce", () => {
  it("is unique per call and long enough to be unguessable", () => {
    const nonces = new Set(Array.from({ length: 50 }, () => createNonce()));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) expect(atob(nonce).length).toBe(16);
  });
});

describe("buildCsp", () => {
  const csp = buildCsp({ nonce: "abc123", supabaseUrl: "https://project.supabase.co/rest/v1" });

  it("forbids framing, plugins, a hijacked <base> and form posts to other sites", () => {
    expect(directive(csp, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(csp, "object-src")).toEqual(["'none'"]);
    expect(directive(csp, "base-uri")).toEqual(["'self'"]);
    expect(directive(csp, "form-action")).toEqual(["'self'"]);
    expect(forbidsFraming(csp)).toBe(true);
  });

  it("runs only scripts with this request's nonce, never inline or eval in production", () => {
    const scripts = directive(csp, "script-src");
    expect(scripts).toContain("'nonce-abc123'");
    expect(scripts).toContain("'strict-dynamic'");
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
    expect(scripts).not.toContain("*");
  });

  it("allows eval only in development", () => {
    expect(directive(buildCsp({ nonce: "n", isDev: true }), "script-src")).toContain("'unsafe-eval'");
  });

  it("limits other origins to Supabase (photos, auth) and Google profile pictures", () => {
    expect(directive(csp, "default-src")).toEqual(["'self'"]);
    expect(directive(csp, "connect-src")).toEqual(["'self'", "https://project.supabase.co"]);
    expect(directive(csp, "img-src")).toEqual([
      "'self'",
      "blob:",
      "data:",
      "https://project.supabase.co",
      "https://*.googleusercontent.com",
    ]);
  });

  it("upgrades insecure requests in production only", () => {
    expect(csp).toContain("upgrade-insecure-requests");
    expect(buildCsp({ nonce: "n", isDev: true })).not.toContain("upgrade-insecure-requests");
  });

  it("ignores a Supabase URL that is not http(s)", () => {
    expect(directive(buildCsp({ nonce: "n", supabaseUrl: "javascript:alert(1)" }), "connect-src")).toEqual(["'self'"]);
    expect(originOf("not a url")).toBeNull();
    expect(originOf(undefined)).toBeNull();
  });
});

describe("applySecurityHeaders", () => {
  it("sets CSP, HSTS, nosniff and framing protection", () => {
    const headers = new Headers();
    applySecurityHeaders({ headers }, buildCsp({ nonce: "n" }));
    expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("strict-transport-security")).toBe(HSTS_VALUE);
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("x-frame-options")).toBe("DENY");
  });

  it("keeps HSTS at one year or more", () => {
    const maxAge = Number(/max-age=(\d+)/.exec(HSTS_VALUE)?.[1]);
    expect(maxAge).toBeGreaterThanOrEqual(31536000);
  });
});

describe("next.config.ts headers()", () => {
  it("sends the security headers on every path, static files included", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const all = rules.find((rule) => rule.source === "/:path*");
    expect(all, "a rule for /:path*").toBeDefined();
    const byKey = Object.fromEntries(all!.headers.map((h) => [h.key, h.value]));
    expect(byKey["Strict-Transport-Security"]).toBe(HSTS_VALUE);
    expect(byKey["X-Content-Type-Options"]).toBe("nosniff");
    expect(byKey["Content-Security-Policy"]).toBe(BASELINE_CSP);
    expect(forbidsFraming(byKey["Content-Security-Policy"])).toBe(true);
    for (const key of Object.keys(STATIC_SECURITY_HEADERS)) expect(byKey[key], key).toBeDefined();
  });

  it("does not advertise the framework", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
