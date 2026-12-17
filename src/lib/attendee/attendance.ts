import { cache } from "react";
import { cookies } from "next/headers";

import { requireUser } from "@/lib/auth/session";
import { ACTIVE_EVENT_COOKIE, pickActiveEventId } from "@/lib/active-event";
import { PHOTO_BUCKET, readStoredLinks, type ProfileLink } from "@/lib/domain/profile-input";
import { createClient } from "@/lib/supabase/server";
import type { EventStatus, Visibility } from "@/lib/supabase/types";

/** One event the signed-in user has joined, with their own attendee profile in it. Server-only. */
export type Attendance = {
  attendeeId: string;
  event: {
    id: string;
    name: string;
    startsOn: string;
    endsOn: string;
    venue: string | null;
    status: EventStatus;
    timeZone: string;
  };
  profile: {
    name: string;
    jobTitle: string | null;
    company: string | null;
    bio: string | null;
    photoPath: string | null;
    links: ProfileLink[];
    visibility: Visibility;
  };
};

/**
 * The events the caller has JOINED (status = 'joined'), soonest first. Reads only the caller's own
 * attendee rows (RLS: attendees_select_own_managers_or_platform) and the events they can see.
 * Server Actions call this directly (always fresh); pages use the per-request cached
 * getMyAttendances().
 */
export async function loadMyAttendances(): Promise<Attendance[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("attendees")
    .select(
      "id, name, job_title, company, bio, photo_path, links, visibility, events (id, name, starts_on, ends_on, venue, status, time_zone)",
    )
    .eq("user_id", user.id)
    .eq("status", "joined");
  if (error) throw new Error("Could not load your events.");

  return (data ?? [])
    .flatMap((row): Attendance[] => {
      const event = row.events;
      if (!event) return [];
      return [
        {
          attendeeId: row.id,
          event: {
            id: event.id,
            name: event.name,
            startsOn: event.starts_on,
            endsOn: event.ends_on,
            venue: event.venue,
            status: event.status,
            timeZone: event.time_zone,
          },
          profile: {
            name: row.name,
            jobTitle: row.job_title,
            company: row.company,
            bio: row.bio,
            photoPath: row.photo_path,
            links: readStoredLinks(row.links),
            visibility: row.visibility,
          },
        },
      ];
    })
    .sort((a, b) => a.event.startsOn.localeCompare(b.event.startsOn) || a.event.name.localeCompare(b.event.name));
}

export const getMyAttendances = cache(loadMyAttendances);

/**
 * The attendance for the "current event": the `nw_event` cookie when it names an event the user
 * has joined, otherwise the soonest open event (see pickActiveEventId). Null when they joined none.
 * The cookie is never trusted on its own: it is matched against the user's own attendee rows.
 */
export async function getActiveAttendance(): Promise<{ active: Attendance | null; all: Attendance[] }> {
  const all = await getMyAttendances();
  const cookieStore = await cookies();
  const activeId = pickActiveEventId(
    cookieStore.get(ACTIVE_EVENT_COOKIE)?.value,
    all.map((a) => ({ id: a.event.id, startsOn: a.event.startsOn, status: a.event.status })),
  );
  return { active: all.find((a) => a.event.id === activeId) ?? null, all };
}

const SIGNED_URL_SECONDS = 60 * 60;

/** Short-lived signed URL for a profile photo (private bucket), or null if there is none or it cannot be read. */
export async function getPhotoUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  return error ? null : data.signedUrl;
}

/** Signed URLs for several photos in one call (e.g. a directory page). Missing or unreadable paths are left out. */
export async function getPhotoUrls(paths: readonly (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const urls = new Map<string, string>();
  if (unique.length === 0) return urls;
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(unique, SIGNED_URL_SECONDS);
  if (error || !data) return urls;
  for (const item of data) {
    if (item.path && item.signedUrl && !item.error) urls.set(item.path, item.signedUrl);
  }
  return urls;
}
