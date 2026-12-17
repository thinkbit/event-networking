/**
 * Sliding-window rate limiter (NET-SEC). Pure and clock-injectable so it can be unit-tested.
 *
 * It keeps the time of every allowed attempt per key (at most `limit` of them) and refuses the next
 * one until the oldest has left the window, so "10 per minute" means exactly that: the 11th attempt
 * inside any 60-second span is refused. Refused attempts are not recorded, so the block ends one
 * window after the last allowed attempt.
 *
 * The state lives in the memory of one server instance. That stops a script hammering the sign-in
 * form, but it is not shared between serverless instances; Supabase Auth applies its own limits
 * (per email, per IP) behind it. See SECURITY.md, "Rate limits".
 */

export type RateLimitResult = {
  allowed: boolean;
  /** Attempts left in the current window after this one (0 when refused). */
  remaining: number;
  /** Whole seconds until another attempt is allowed (0 when allowed). */
  retryAfterSeconds: number;
};

export type RateLimiterOptions = {
  /** Attempts allowed per window. */
  limit: number;
  windowMs: number;
  /** Most keys kept at once; the oldest are dropped first so memory stays bounded. */
  maxKeys?: number;
  now?: () => number;
};

export type RateLimiter = {
  consume(key: string): RateLimitResult;
  /** Forget a key (used by tests). */
  reset(key?: string): void;
};

export function createRateLimiter({ limit, windowMs, maxKeys = 10_000, now = Date.now }: RateLimiterOptions): RateLimiter {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("limit must be a whole number of at least 1");
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new RangeError("windowMs must be positive");

  const hits = new Map<string, number[]>();

  function prune(at: number) {
    for (const [key, times] of hits) {
      if (times.length === 0 || times[times.length - 1] <= at - windowMs) hits.delete(key);
    }
  }

  return {
    consume(key) {
      const at = now();
      const times = (hits.get(key) ?? []).filter((t) => t > at - windowMs);

      if (times.length >= limit) {
        hits.set(key, times);
        return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((times[0] + windowMs - at) / 1000)) };
      }

      times.push(at);
      // Re-insert so the most recently used key is the newest (Map keeps insertion order).
      hits.delete(key);
      hits.set(key, times);

      if (hits.size > maxKeys) {
        prune(at);
        // Still too many live keys (a flood from many addresses): drop the least recently used.
        for (const oldest of hits.keys()) {
          if (hits.size <= maxKeys) break;
          hits.delete(oldest);
        }
      }
      return { allowed: true, remaining: limit - times.length, retryAfterSeconds: 0 };
    },
    reset(key) {
      if (key === undefined) hits.clear();
      else hits.delete(key);
    },
  };
}

/**
 * The address of the person making the request. Order matters because some headers can be set by
 * the client:
 *   1. `x-nf-client-connection-ip`: set by Netlify itself, which replaces any value sent by the client;
 *   2. `x-real-ip`: set by a single trusted reverse proxy;
 *   3. the LAST `x-forwarded-for` entry: the one our nearest proxy appended. The first entry is
 *      client-controlled, so using it would let anyone dodge the limit by inventing addresses.
 * Falls back to "unknown", which all such requests then share (stricter, never looser).
 */
export function clientAddress(headers: Pick<Headers, "get">): string {
  const netlify = headers.get("x-nf-client-connection-ip")?.trim();
  if (netlify) return netlify;
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return "unknown";
}
