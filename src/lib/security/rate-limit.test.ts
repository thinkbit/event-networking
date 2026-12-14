import { describe, expect, it } from "vitest";

import { clientAddress, createRateLimiter } from "./rate-limit";

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("createRateLimiter", () => {
  it("allows 10 attempts in a minute and refuses the 11th", () => {
    const c = clock();
    const limiter = createRateLimiter({ limit: 10, windowMs: 60_000, now: c.now });
    for (let i = 1; i <= 10; i++) {
      expect(limiter.consume("1.2.3.4").allowed, `attempt ${i}`).toBe(true);
      c.advance(1_000);
    }
    const eleventh = limiter.consume("1.2.3.4");
    expect(eleventh.allowed).toBe(false);
    expect(eleventh.remaining).toBe(0);
    expect(eleventh.retryAfterSeconds).toBeGreaterThan(0);
    expect(eleventh.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it("counts down what is left", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000, now: clock().now });
    expect([1, 2, 3].map(() => limiter.consume("a").remaining)).toEqual([2, 1, 0]);
  });

  it("allows attempts again once the oldest has left the window (sliding, not a fixed block)", () => {
    const c = clock();
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000, now: c.now });
    limiter.consume("a"); // t = 0
    c.advance(30_000);
    limiter.consume("a"); // t = 30 s
    expect(limiter.consume("a").allowed).toBe(false);
    c.advance(29_999); // 59.999 s: the first is still inside the window
    expect(limiter.consume("a").allowed).toBe(false);
    c.advance(1); // 60 s: the first has left
    expect(limiter.consume("a").allowed).toBe(true);
    expect(limiter.consume("a").allowed).toBe(false);
  });

  it("does not extend the block when refused attempts keep coming", () => {
    const c = clock();
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: c.now });
    limiter.consume("a");
    for (let i = 0; i < 30; i++) {
      c.advance(1_000);
      expect(limiter.consume("a").allowed).toBe(false);
    }
    c.advance(30_000); // 60 s after the only allowed attempt
    expect(limiter.consume("a").allowed).toBe(true);
  });

  it("keeps addresses apart", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: clock().now });
    expect(limiter.consume("1.1.1.1").allowed).toBe(true);
    expect(limiter.consume("1.1.1.1").allowed).toBe(false);
    expect(limiter.consume("2.2.2.2").allowed).toBe(true);
  });

  it("bounds memory: the least recently used address is dropped past maxKeys", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 3, now: clock().now });
    for (const key of ["a", "b", "c", "d"]) limiter.consume(key);
    // "a" was dropped, so it starts fresh; "d" is still counted.
    expect(limiter.consume("d").allowed).toBe(false);
    expect(limiter.consume("a").allowed).toBe(true);
  });

  it("rejects settings that would disable the limit", () => {
    expect(() => createRateLimiter({ limit: 0, windowMs: 1000 })).toThrow(RangeError);
    expect(() => createRateLimiter({ limit: 1.5, windowMs: 1000 })).toThrow(RangeError);
    expect(() => createRateLimiter({ limit: 5, windowMs: 0 })).toThrow(RangeError);
  });
});

describe("clientAddress", () => {
  const h = (init: Record<string, string>) => new Headers(init);

  it("trusts the address Netlify sets over anything the client sent", () => {
    expect(clientAddress(h({ "x-nf-client-connection-ip": "203.0.113.7", "x-forwarded-for": "9.9.9.9, 10.0.0.1" }))).toBe("203.0.113.7");
  });

  it("uses x-real-ip next", () => {
    expect(clientAddress(h({ "x-real-ip": "198.51.100.4", "x-forwarded-for": "9.9.9.9" }))).toBe("198.51.100.4");
  });

  it("takes the LAST x-forwarded-for entry, so an invented first address changes nothing", () => {
    const real = "203.0.113.50";
    expect(clientAddress(h({ "x-forwarded-for": `6.6.6.6, ${real}` }))).toBe(real);
    expect(clientAddress(h({ "x-forwarded-for": `7.7.7.7, ${real}` }))).toBe(real);
  });

  it("falls back to one shared key when there is no address at all", () => {
    expect(clientAddress(h({}))).toBe("unknown");
  });
});
