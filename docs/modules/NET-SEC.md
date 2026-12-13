# NET-SEC: Security hardening

Whole-app security pass. The full write-up (headers, rate limits, RLS audit with every table and policy, storage buckets, dependency audit, logging) is in [SECURITY.md](../../SECURITY.md); this file lists where the code and tests live.

| Area | Code | Tests |
|---|---|---|
| Security headers and CSP | `src/lib/security/headers.ts`, `src/proxy.ts`, `next.config.ts`, nonce on the theme script in `src/app/layout.tsx` | `src/lib/security/headers.test.ts`, `src/proxy.test.ts` |
| Sign-in rate limit (10 per minute per address) | `src/lib/security/rate-limit.ts`, `src/lib/security/sign-in-limit.ts`, `src/app/auth/actions.ts`, `src/app/auth/callback/route.ts` | `src/lib/security/rate-limit.test.ts`, `src/app/auth/rate-limit.test.ts` |
| RLS audit, explicit deny policies, trigger function grants, storage buckets | `supabase/migrations/20261213150325_security_hardening.sql` | `supabase/tests/security_hardening.test.sql` (28 checks, whole-schema: fails for any later table, function or bucket that breaks the rules) |
| Logs | `src/lib/security/redact.ts`, `src/instrumentation.ts` | `src/lib/security/redact.test.ts`, `src/instrumentation.test.ts`, `src/lib/security/log-guard.test.ts` |
| Dependency audit | `npm run audit:deps` | n/a (0 vulnerabilities on 2026-12-13) |

Environment: `SIGN_IN_RATE_LIMIT_PER_MINUTE` (optional, default 10) raises the sign-in limit for events whose attendees share one public address. It is not a secret.
