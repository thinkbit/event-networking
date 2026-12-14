import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const updateSession = vi.fn();
vi.mock("@/lib/supabase/middleware", () => ({ updateSession: (...args: unknown[]) => updateSession(...args) }));

import { proxy } from "./proxy";

function request(path = "/profile") {
  return new NextRequest(`https://networking.example.ph${path}`);
}

function expectSecurityHeaders(response: Response) {
  const csp = response.headers.get("content-security-policy") ?? "";
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toMatch(/script-src [^;]*'nonce-[A-Za-z0-9+/=]+'/);
  expect(response.headers.get("strict-transport-security")).toMatch(/^max-age=\d{8,}/);
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("x-frame-options")).toBe("DENY");
}

describe("proxy security headers", () => {
  beforeEach(() => {
    updateSession.mockReset();
  });

  it("adds them to a normal page response", async () => {
    updateSession.mockResolvedValue(NextResponse.next());
    expectSecurityHeaders(await proxy(request()));
  });

  it("adds them to the redirect for a signed-out visitor", async () => {
    updateSession.mockResolvedValue(NextResponse.redirect("https://networking.example.ph/login"));
    const response = await proxy(request("/organize"));
    expect(response.status).toBe(307);
    expectSecurityHeaders(response);
  });

  it("adds them to the 403 page", async () => {
    updateSession.mockResolvedValue(
      NextResponse.rewrite("https://networking.example.ph/forbidden", { status: 403 }),
    );
    const response = await proxy(request("/admin"));
    expectSecurityHeaders(response);
  });

  it("still sends them, with a 503, when the session check throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    updateSession.mockRejectedValue(new Error("Missing NEXT_PUBLIC_SUPABASE_URL for jane@example.com"));
    const response = await proxy(request());
    expect(response.status).toBe(503);
    expectSecurityHeaders(response);
    // The error message is never logged: it could carry a value from the request.
    expect(JSON.stringify(log.mock.calls)).not.toContain("jane@example.com");
    log.mockRestore();
  });

  it("uses a new nonce for every request and passes it to the page as x-nonce", async () => {
    updateSession.mockImplementation(async () => NextResponse.next());
    const first = await proxy(request());
    const second = await proxy(request());
    const nonceOf = (r: Response) => /'nonce-([^']+)'/.exec(r.headers.get("content-security-policy") ?? "")?.[1];
    expect(nonceOf(first)).toBeTruthy();
    expect(nonceOf(first)).not.toBe(nonceOf(second));

    const forwarded = updateSession.mock.calls[0][1] as Headers;
    expect(forwarded.get("x-nonce")).toBe(nonceOf(first));
    expect(forwarded.get("content-security-policy")).toBe(first.headers.get("content-security-policy"));
  });
});
