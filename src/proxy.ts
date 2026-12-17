import { NextResponse, type NextRequest } from "next/server";

import { applySecurityHeaders, buildCsp, createNonce } from "@/lib/security/headers";
import { logError } from "@/lib/security/redact";
import { updateSession } from "@/lib/supabase/middleware";

// Next.js 16: this file replaces middleware.ts (same API, new name).
export async function proxy(request: NextRequest) {
  // NET-SEC: a fresh nonce per request; the CSP goes on the request (so Next puts the nonce on its
  // scripts while rendering) and on the response, whatever it is: page, redirect or 403.
  const nonce = createNonce();
  const csp = buildCsp({
    nonce,
    isDev: process.env.NODE_ENV === "development",
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  let response: NextResponse;
  try {
    response = await updateSession(request, requestHeaders);
  } catch (error) {
    // Misconfiguration (for example missing env values) must not turn into a response without
    // security headers. Log the error name and code only, never the message.
    logError("proxy failed", error);
    response = new NextResponse("Service unavailable", { status: 503 });
  }

  applySecurityHeaders(response, csp);
  return response;
}

export const config = {
  matcher: [
    // Everything except Next internals and static files. Those get their headers from next.config.ts.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
  ],
};
