import { NextResponse, type NextRequest } from "next/server";

import { safeNextPath } from "@/lib/routes";
import { isSignInRateLimited } from "@/lib/security/sign-in-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Google OAuth redirect target: exchanges the code for a session, then continues to `next`.
 * (Email-code sign-in does not come through here; it verifies in a server action.)
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (!code) return NextResponse.redirect(new URL("/login?error=auth", request.url));
  // NET-SEC: the OAuth return counts as a sign-in attempt too.
  if (await isSignInRateLimited()) return NextResponse.redirect(new URL("/login?error=rate", request.url));

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL("/login?error=auth", request.url));

  return NextResponse.redirect(new URL(next, request.url));
}
