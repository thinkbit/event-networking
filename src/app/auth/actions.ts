"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { sendCodeSchema, verifyCodeSchema } from "@/lib/auth/login-input";
import { getSiteUrl } from "@/lib/env";
import { safeNextPath } from "@/lib/routes";
import { isSignInRateLimited } from "@/lib/security/sign-in-limit";
import { createClient } from "@/lib/supabase/server";

function loginUrl(params: Record<string, string>): string {
  return `/login?${new URLSearchParams(params).toString()}`;
}

/** Starts Google OAuth. Any Google account may sign in (attendees are external people). */
export async function signInWithGoogle(formData: FormData) {
  const next = safeNextPath(formData.get("next")?.toString());
  if (await isSignInRateLimited()) redirect(loginUrl({ error: "rate", next }));
  const headerList = await headers();
  const siteUrl = getSiteUrl(headerList.get("origin") ?? undefined);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${siteUrl}/auth/callback?next=${encodeURIComponent(next)}`,
      queryParams: { prompt: "select_account" },
    },
  });

  if (error || !data.url) redirect(loginUrl({ error: "auth", next }));
  redirect(data.url);
}

/**
 * Step 1 of email sign-in: Supabase Auth emails a one-time code (and creates the user on first
 * sign-in). This is Supabase's own auth email, not app email; app emails go to the outbox table.
 */
export async function sendEmailCode(formData: FormData) {
  const next = safeNextPath(formData.get("next")?.toString());
  const parsed = sendCodeSchema.safeParse({ email: formData.get("email")?.toString() ?? "" });
  if (!parsed.success) redirect(loginUrl({ error: "email", next }));
  if (await isSignInRateLimited()) redirect(loginUrl({ error: "rate", next }));

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { shouldCreateUser: true },
  });

  // Same response whether or not the address exists; rate limits come back as an error.
  if (error) redirect(loginUrl({ error: error.status === 429 ? "rate" : "send", next }));
  redirect(loginUrl({ step: "code", email: parsed.data.email, next }));
}

/** Step 2 of email sign-in: verify the code and start the session. */
export async function verifyEmailCode(formData: FormData) {
  const next = safeNextPath(formData.get("next")?.toString());
  const rawEmail = formData.get("email")?.toString() ?? "";
  const parsed = verifyCodeSchema.safeParse({ email: rawEmail, code: formData.get("code")?.toString() ?? "" });
  if (!parsed.success) redirect(loginUrl({ step: "code", email: rawEmail, error: "code", next }));
  if (await isSignInRateLimited()) redirect(loginUrl({ step: "code", email: parsed.data.email, error: "rate", next }));

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    email: parsed.data.email,
    token: parsed.data.code,
    type: "email",
  });

  if (error) redirect(loginUrl({ step: "code", email: parsed.data.email, error: "code", next }));
  redirect(next);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
