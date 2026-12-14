import { headers } from "next/headers";

import { getSignInRateLimit } from "@/lib/env";
import { clientAddress, createRateLimiter, type RateLimiter } from "./rate-limit";

const WINDOW_MS = 60_000;

type Store = { limit: number; limiter: RateLimiter };
const globalStore = globalThis as typeof globalThis & { __nwSignInLimiter?: Store };

/**
 * One limiter per server instance, kept on `globalThis` because Next bundles server actions and
 * route handlers separately: a module-level variable would give each its own counter and double
 * the allowance.
 */
function limiter(): RateLimiter {
  const limit = getSignInRateLimit();
  if (!globalStore.__nwSignInLimiter || globalStore.__nwSignInLimiter.limit !== limit) {
    globalStore.__nwSignInLimiter = { limit, limiter: createRateLimiter({ limit, windowMs: WINDOW_MS }) };
  }
  return globalStore.__nwSignInLimiter.limiter;
}

/**
 * Counts one sign-in attempt (email code request, code check, Google start or OAuth return) from the
 * caller's address, and says whether it must be refused. All sign-in steps share one allowance of
 * 10 a minute per address, so the 11th attempt in a minute is refused.
 */
export async function isSignInRateLimited(): Promise<boolean> {
  const address = clientAddress(await headers());
  return !limiter().consume(`sign-in:${address}`).allowed;
}

/** Test helper: forget all counters. */
export function resetSignInRateLimit(): void {
  globalStore.__nwSignInLimiter?.limiter.reset();
}
