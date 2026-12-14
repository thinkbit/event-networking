import { beforeEach, describe, expect, it, vi } from "vitest";

// A tiny stand-in for the request headers Next gives to server actions.
let requestHeaders = new Headers();
const signInWithOtp = vi.fn();
const verifyOtp = vi.fn();
const signInWithOAuth = vi.fn();
const exchangeCodeForSession = vi.fn();

vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));
vi.mock("next/navigation", () => ({
  // Like the real one, redirect() never returns: it throws, carrying the target.
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { signInWithOtp, verifyOtp, signInWithOAuth, exchangeCodeForSession } }),
}));

import { NextRequest } from "next/server";

import { resetSignInRateLimit } from "@/lib/security/sign-in-limit";
import { sendEmailCode, signInWithGoogle, verifyEmailCode } from "./actions";
import { GET as oauthCallback } from "./callback/route";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

async function redirectedTo(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    const match = /^REDIRECT (.*)$/.exec((error as Error).message);
    if (!match) throw error;
    return match[1];
  }
}

const send = (email = "sample.attendee01@example.com") => sendEmailCode(form({ email, next: "/" }));

beforeEach(() => {
  vi.clearAllMocks();
  resetSignInRateLimit();
  delete process.env.SIGN_IN_RATE_LIMIT_PER_MINUTE;
  requestHeaders = new Headers({ "x-nf-client-connection-ip": "203.0.113.10" });
  signInWithOtp.mockResolvedValue({ error: null });
  verifyOtp.mockResolvedValue({ error: null });
  signInWithOAuth.mockResolvedValue({ data: { url: "https://accounts.example.com/o" }, error: null });
  exchangeCodeForSession.mockResolvedValue({ error: null });
});

describe("sign-in rate limit", () => {
  it("lets 10 code requests a minute through and refuses the 11th with a clear error", async () => {
    for (let i = 1; i <= 10; i++) {
      expect(await redirectedTo(() => send()), `attempt ${i}`).toMatch(/step=code/);
    }
    expect(signInWithOtp).toHaveBeenCalledTimes(10);

    const eleventh = await redirectedTo(() => send());
    expect(eleventh).toBe("/login?error=rate&next=%2F");
    // The refused attempt never reached Supabase Auth, so no email is sent.
    expect(signInWithOtp).toHaveBeenCalledTimes(10);
  });

  it("counts the code check and Google start in the same allowance", async () => {
    for (let i = 0; i < 4; i++) await redirectedTo(() => send());
    for (let i = 0; i < 3; i++) await redirectedTo(() => verifyEmailCode(form({ email: "sample.attendee01@example.com", code: "123456", next: "/" })));
    for (let i = 0; i < 3; i++) await redirectedTo(() => signInWithGoogle(form({ next: "/" })));
    expect(await redirectedTo(() => send())).toMatch(/error=rate/);
    expect(await redirectedTo(() => verifyEmailCode(form({ email: "sample.attendee01@example.com", code: "123456", next: "/" })))).toMatch(/step=code.*error=rate|error=rate.*step=code/);
    expect(await redirectedTo(() => signInWithGoogle(form({ next: "/" })))).toMatch(/error=rate/);
    expect(verifyOtp).toHaveBeenCalledTimes(3);
    expect(signInWithOAuth).toHaveBeenCalledTimes(3);
  });

  it("brute-forcing the 6-digit code is stopped after 10 guesses a minute", async () => {
    for (let i = 0; i < 10; i++) {
      verifyOtp.mockResolvedValueOnce({ error: { message: "bad code" } });
      expect(await redirectedTo(() => verifyEmailCode(form({ email: "sample.attendee01@example.com", code: String(100000 + i), next: "/" })))).toMatch(/error=code/);
    }
    expect(await redirectedTo(() => verifyEmailCode(form({ email: "sample.attendee01@example.com", code: "999999", next: "/" })))).toMatch(/error=rate/);
    expect(verifyOtp).toHaveBeenCalledTimes(10);
  });

  it("limits each address on its own", async () => {
    for (let i = 0; i < 11; i++) await redirectedTo(() => send());
    expect(await redirectedTo(() => send())).toMatch(/error=rate/);
    requestHeaders = new Headers({ "x-nf-client-connection-ip": "203.0.113.11" });
    expect(await redirectedTo(() => send())).toMatch(/step=code/);
  });

  it("is not dodged by a made-up X-Forwarded-For", async () => {
    requestHeaders = new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.50" });
    for (let i = 0; i < 10; i++) await redirectedTo(() => send());
    requestHeaders = new Headers({ "x-forwarded-for": "7.7.7.7, 203.0.113.50" });
    expect(await redirectedTo(() => send())).toMatch(/error=rate/);
  });

  it("refuses the Google return as well, without exchanging the code", async () => {
    for (let i = 0; i < 10; i++) await redirectedTo(() => signInWithGoogle(form({ next: "/" })));
    const response = await oauthCallback(new NextRequest("https://networking.example.ph/auth/callback?code=abc&next=/"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://networking.example.ph/login?error=rate");
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("still validates the email before it spends an attempt", async () => {
    for (let i = 0; i < 20; i++) expect(await redirectedTo(() => send("not an email"))).toMatch(/error=email/);
    expect(await redirectedTo(() => send())).toMatch(/step=code/);
  });

  it("can be raised for venues that share one address, with SIGN_IN_RATE_LIMIT_PER_MINUTE", async () => {
    process.env.SIGN_IN_RATE_LIMIT_PER_MINUTE = "30";
    for (let i = 0; i < 30; i++) expect(await redirectedTo(() => send())).toMatch(/step=code/);
    expect(await redirectedTo(() => send())).toMatch(/error=rate/);
  });

  it("ignores an invalid SIGN_IN_RATE_LIMIT_PER_MINUTE and keeps 10", async () => {
    process.env.SIGN_IN_RATE_LIMIT_PER_MINUTE = "0";
    for (let i = 0; i < 10; i++) await redirectedTo(() => send());
    expect(await redirectedTo(() => send())).toMatch(/error=rate/);
  });
});
