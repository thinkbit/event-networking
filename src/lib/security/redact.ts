/**
 * Keeps personal data and secrets out of server logs (NET-SEC, RA 10173).
 *
 * `redactText()` masks emails, Philippine and international phone numbers, JWTs and bearer
 * tokens, Supabase keys, `token=...` style pairs and long opaque strings (badge codes).
 * `redactArg()` turns any console argument into safe text: errors keep their name and masked
 * message, objects are printed with sensitive keys (email, phone, token, body, note...) hidden.
 * `installLogRedaction()` wraps the console methods with them, so lines written by libraries are
 * covered too. Pure and dependency free; it never throws.
 */

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const AUTH_HEADER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const SUPABASE_KEY = /\bsb[a-z]?_(?:publishable|secret|[a-z]+)_[A-Za-z0-9_-]{8,}/g;
// token=abc, "access_token":"abc", password: abc, ?code=abc (OAuth), badge_code=abc ...
const SECRET_PAIR =
  /(["']?\b(?:access_token|refresh_token|id_token|provider_token|token|password|passwd|secret|api_?key|apikey|authorization|cookie|badge_code|otp)\b["']?\s*[:=]\s*)(["']?)[^\s"'&,;}]+/gi;
const OAUTH_CODE_PARAM = /([?&]code=)[^\s&"']+/gi;
// +63 917 123 4567, 0917-123-4567, 09171234567, (02) 8123 4567, +1 (415) 555 0100
const PH_MOBILE = /(?<![\d.])(?:\+?63[\s.-]?|0)9\d{2}[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g;
const PH_LANDLINE = /(?<![\d.])\(?0?2\)?[\s.-]?[78]\d{3}[\s.-]?\d{4}(?!\d)/g;
const INTERNATIONAL = /(?<![\w.])\+\d[\d\s().-]{7,}\d(?!\d)/g;
// 32+ letters and digits in a row (a badge code, a raw key). UUIDs have hyphens, so they stay readable.
const OPAQUE = /\b[0-9A-Za-z]{32,}\b/g;

export function redactText(text: string): string {
  return text
    .replace(JWT, "[token]")
    .replace(AUTH_HEADER, "$1 [token]")
    .replace(SUPABASE_KEY, "[token]")
    .replace(SECRET_PAIR, "$1$2[redacted]")
    .replace(OAUTH_CODE_PARAM, "$1[redacted]")
    .replace(EMAIL, "[email]")
    .replace(PH_MOBILE, "[phone]")
    .replace(PH_LANDLINE, "[phone]")
    .replace(INTERNATIONAL, "[phone]")
    .replace(OPAQUE, "[redacted]");
}

/** Keys whose value is never printed, whatever it contains. */
const SENSITIVE_KEY =
  /^(?:email|e_?mail|phone|mobile|msisdn|token|.*_token|password|secret|api_?key|authorization|cookie|set-cookie|body|form_?data|badge_?code|note|notes|bio|message|details|hint)$/i;

function maskKeys(_key: string, value: unknown): unknown {
  if (_key && SENSITIVE_KEY.test(_key)) return "[redacted]";
  if (typeof value === "bigint") return value.toString();
  return value;
}

export function redactArg(arg: unknown): string {
  try {
    if (typeof arg === "string") return redactText(arg);
    if (arg instanceof Error) {
      // Message and stack may echo a value from the request, so both are masked.
      const errorCode = (arg as { code?: unknown }).code;
      const code = typeof errorCode === "string" ? ` (${errorCode})` : "";
      return redactText(`${arg.name}${code}: ${arg.stack ?? arg.message}`);
    }
    if (arg === null || arg === undefined || typeof arg !== "object") return redactText(String(arg));
    return redactText(JSON.stringify(arg, maskKeys) ?? String(arg));
  } catch {
    return "[unprintable]";
  }
}

export function redactArgs(args: unknown[]): string[] {
  return args.map(redactArg);
}

const LEVELS = ["log", "info", "warn", "error", "debug"] as const;
const MARK = Symbol.for("networking.logRedaction");

/** Wraps console.log/info/warn/error/debug once. Safe to call repeatedly. */
export function installLogRedaction(target: Console = console): void {
  const marked = target as Console & { [MARK]?: boolean };
  if (marked[MARK]) return;
  marked[MARK] = true;
  for (const level of LEVELS) {
    const original = target[level].bind(target) as (...args: unknown[]) => void;
    target[level] = (...args: unknown[]) => original(...redactArgs(args));
  }
}

/**
 * The one way app code logs a failure: a short fixed label plus the error's name and code. The
 * message, stack, request and database details are left out on purpose.
 */
export function logError(label: string, error?: unknown): void {
  const name = error instanceof Error ? error.name : "unknown";
  const code =
    error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : undefined;
  console.error(redactText(label), name, ...(code ? [redactText(code)] : []));
}
