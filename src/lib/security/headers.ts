/**
 * Security response headers (NET-SEC). Pure helpers so they can be unit-tested; they are applied
 * in two places:
 *   - src/proxy.ts adds the full, per-request Content-Security-Policy (with a nonce) to every page,
 *     redirect and 403 response it handles;
 *   - next.config.ts `headers()` adds the static headers (and a baseline CSP) to every path,
 *     including the static files the proxy does not run on.
 */

/** One year. `preload` is left out on purpose: it is hard to undo and the domain is shared. */
export const HSTS_VALUE = "max-age=31536000; includeSubDomains";

/** Headers that never change between requests. */
export const STATIC_SECURITY_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": HSTS_VALUE,
  "X-Content-Type-Options": "nosniff",
  // Legacy twin of `frame-ancestors 'none'` for browsers that ignore CSP.
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/**
 * Directives that hold for every response, with or without a nonce. They do not restrict where
 * scripts or styles load from, so this is also the CSP of static files.
 */
export const BASELINE_CSP_DIRECTIVES = [
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
] as const;

export const BASELINE_CSP = BASELINE_CSP_DIRECTIVES.join("; ");

/** A fresh, unguessable value for every request (128 bits, base64). */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The origin (scheme + host) of a URL, or null when it is not a valid http(s) URL. */
export function originOf(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : null;
  } catch {
    return null;
  }
}

export type CspOptions = {
  nonce: string;
  /** `next dev` needs eval for React's debug stack traces; production never does. */
  isDev?: boolean;
  /** NEXT_PUBLIC_SUPABASE_URL: signed profile photo URLs and Auth calls go to this origin. */
  supabaseUrl?: string | null;
};

/**
 * The full policy for a page. Scripts run only with this request's nonce ('strict-dynamic' lets
 * those scripts load their own chunks); nothing can frame the app; plugins, `<base>` and form posts
 * to other sites are blocked. Styles allow inline because the UI kit (sonner, Radix) and React
 * style attributes need it; script injection is what the nonce stops.
 */
export function buildCsp({ nonce, isDev = false, supabaseUrl }: CspOptions): string {
  const supabase = originOf(supabaseUrl);
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    // Own files, in-browser previews (blob:), QR codes (data:), signed photo URLs from Supabase
    // Storage and Google profile pictures.
    `img-src 'self' blob: data:${supabase ? ` ${supabase}` : ""} https://*.googleusercontent.com`,
    "font-src 'self'",
    `connect-src 'self'${supabase ? ` ${supabase}` : ""}${isDev ? " ws: wss:" : ""}`,
    "media-src 'none'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    ...BASELINE_CSP_DIRECTIVES,
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ];
  return directives.join("; ");
}

/** Sets every security header on a response (or any object with a `headers.set`). */
export function applySecurityHeaders(
  target: { headers: Pick<Headers, "set"> },
  csp: string,
): void {
  for (const [name, value] of Object.entries(STATIC_SECURITY_HEADERS)) target.headers.set(name, value);
  target.headers.set("Content-Security-Policy", csp);
}

/** True when a CSP value forbids being framed by anyone (`frame-ancestors 'none'`). */
export function forbidsFraming(csp: string | null | undefined): boolean {
  if (!csp) return false;
  return csp.split(";").some((d) => d.trim() === "frame-ancestors 'none'");
}
