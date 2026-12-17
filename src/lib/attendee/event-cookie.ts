import { cookies } from "next/headers";

import { ACTIVE_EVENT_COOKIE } from "@/lib/active-event";

/** Remembers the current event for a year. Call only from Server Actions / Route Handlers. */
export async function setActiveEventCookie(eventId: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_EVENT_COOKIE, eventId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
}
