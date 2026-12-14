import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getClaims = vi.fn();
const maybeSingle = vi.fn();
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getClaims },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  }),
}));

import { updateSession } from "./middleware";

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://placeholder.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "placeholder";
  getClaims.mockResolvedValue({ data: { claims: { sub: "user-1" } } });
  maybeSingle.mockResolvedValue({ data: { role: "user" } });
});

describe("updateSession nonce forwarding", () => {
  it("forwards the nonce headers when it rewrites to the 403 page, so the page can render its scripts", async () => {
    const forwarded = new Headers({ "x-nonce": "abc123", "content-security-policy": "script-src 'nonce-abc123'" });
    const response = await updateSession(new NextRequest("https://networking.example.ph/admin"), forwarded);
    expect(response.headers.get("x-middleware-rewrite")).toContain("/forbidden");
    expect(response.status).toBe(403);
    // Next lists the request headers it forwards to the render in this response header.
    expect(response.headers.get("x-middleware-override-headers")).toContain("x-nonce");
    expect(response.headers.get("x-middleware-request-x-nonce")).toBe("abc123");
  });

  it("forwards them on a normal page too", async () => {
    maybeSingle.mockResolvedValue({ data: { role: "admin" } });
    const forwarded = new Headers({ "x-nonce": "abc123" });
    const response = await updateSession(new NextRequest("https://networking.example.ph/admin"), forwarded);
    expect(response.headers.get("x-middleware-request-x-nonce")).toBe("abc123");
  });
});
