import { describe, expect, it, vi } from "vitest";

import { installLogRedaction, logError, redactArg, redactText } from "./redact";

// Fake data only: @example.com / @example.ph addresses and obviously invented numbers.
describe("redactText", () => {
  it.each([
    ["an email", "Invite sent to sample.attendee01@example.com today", "sample.attendee01@example.com"],
    ["an email with a plus tag", "user+tag@example.ph failed", "user+tag@example.ph"],
    ["a PH mobile number (09)", "call 0917 123 4567 now", "0917 123 4567"],
    ["a PH mobile number (+63)", "sms to +63 917 123 4567", "917 123 4567"],
    ["a PH mobile number without spaces", "phone=09171234567", "09171234567"],
    ["a Metro Manila landline", "office (02) 8123 4567", "8123 4567"],
    ["an international number", "whatsapp +1 (415) 555 0100", "555 0100"],
    ["a JWT", "session eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.c2lnbmF0dXJl", "eyJhbGciOiJIUzI1NiJ9"],
    ["a bearer token", "Authorization: Bearer abcdEFGH12345678", "abcdEFGH12345678"],
    ["a token pair", "refresh_token=r-12345-secret-value", "r-12345-secret-value"],
    ["a JSON token", '{"access_token":"tok_live_123456"}', "tok_live_123456"],
    ["a password pair", "password: hunter2hunter2", "hunter2hunter2"],
    ["an OAuth code in a URL", "GET /auth/callback?code=4/0AbCdEf123&next=/", "4/0AbCdEf123"],
    ["a Supabase secret key", "key sb_secret_abcdefgh12345678", "abcdefgh12345678"],
    ["a 32-character badge code", "badge 3f9a1c7e5b2d4a8e9c0b1d2e3f4a5b6c scanned", "3f9a1c7e5b2d4a8e9c0b1d2e3f4a5b6c"],
  ])("masks %s", (_name, input, secret) => {
    const out = redactText(input);
    expect(out).not.toContain(secret);
    expect(out).toMatch(/\[(email|phone|token|redacted)\]/);
  });

  it("keeps ordinary diagnostic text readable", () => {
    const text = "export page failed (23505) for event 10000000-0000-4000-8000-000000000001 at 2026-12-13T08:00:00Z, 1,250 rows, NW003";
    expect(redactText(text)).toBe(text);
  });
});

describe("redactArg", () => {
  it("hides sensitive keys in objects and bodies", () => {
    const out = redactArg({
      email: "sample.attendee01@example.com",
      phone: "09171234567",
      body: "message text from the request",
      nested: { access_token: "abc", note: "private note", kind: "qr" },
    });
    expect(out).not.toMatch(/example\.com|09171234567|message text|private note|abc/);
    expect(out).toContain('"kind":"qr"');
  });

  it("keeps an error's name and code but masks what it echoes", () => {
    const error = Object.assign(new Error("duplicate key: Key (email)=(sample.attendee02@example.com)"), { code: "23505" });
    const out = redactArg(error);
    expect(out).toContain("Error (23505)");
    expect(out).not.toContain("sample.attendee02@example.com");
  });

  it("never throws, even for circular or odd values", () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(redactArg(loop)).toBe("[unprintable]");
    expect(redactArg(undefined)).toBe("undefined");
    expect(redactArg(BigInt(42))).toBe("42");
    expect(redactArg(Symbol("x"))).toBeTypeOf("string");
  });
});

describe("installLogRedaction", () => {
  function fakeConsole() {
    const calls: Record<string, unknown[][]> = { log: [], info: [], warn: [], error: [], debug: [] };
    const target = Object.fromEntries(
      Object.keys(calls).map((level) => [level, (...args: unknown[]) => calls[level].push(args)]),
    ) as unknown as Console;
    return { target, calls };
  }

  it("masks every level, for strings, errors and objects", () => {
    const { target, calls } = fakeConsole();
    installLogRedaction(target);
    target.log("signed in sample.attendee01@example.com");
    target.info({ email: "sample.attendee01@example.com" });
    target.warn("phone 0917 123 4567");
    target.error(new Error("bad token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1In0.c2ln"));
    target.debug("Bearer abcdEFGH12345678");
    const all = JSON.stringify(calls);
    expect(all).not.toMatch(/example\.com|0917 123|eyJhbGci|abcdEFGH/);
    expect(all).toContain("[email]");
  });

  it("wraps only once, however many times it is called", () => {
    const { target, calls } = fakeConsole();
    installLogRedaction(target);
    installLogRedaction(target);
    target.log("hello");
    expect(calls.log).toEqual([["hello"]]);
  });
});

describe("logError", () => {
  it("logs a label, the error name and its code, never its message", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("export failed", Object.assign(new TypeError("jane@example.com sent body={...}"), { code: "42501" }));
    expect(spy).toHaveBeenCalledWith("export failed", "TypeError", "42501");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("jane@example.com");
    spy.mockRestore();
  });

  it("copes with a non-error value", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("export failed", "jane@example.com");
    expect(spy).toHaveBeenCalledWith("export failed", "unknown");
    spy.mockRestore();
  });
});
