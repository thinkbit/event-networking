"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { loadMyAttendances } from "@/lib/attendee/attendance";
import { requireUser } from "@/lib/auth/session";
import { visibilitySchema } from "@/lib/domain/directory";
import { errorMessage } from "@/lib/domain/errors";
import {
  PHOTO_BUCKET,
  buildPhotoPath,
  checkPhoto,
  isOwnPhotoPath,
  parseProfileInput,
  type ProfileFieldErrors,
} from "@/lib/domain/profile-input";
import { createClient } from "@/lib/supabase/server";

export type ProfileFormState = {
  ok?: boolean;
  /** Field-level messages from validation. */
  errors?: ProfileFieldErrors;
  /** Anything else that went wrong (permissions, network). */
  error?: string;
};

export type VisibilityFormState = { ok?: boolean; error?: string };

export type PhotoFormState = { ok?: boolean; error?: string };

const attendeeIdSchema = z.uuid();

/**
 * Resolves the attendee row the form targets. The id comes from a hidden field, but it must be one
 * of the signed-in user's own JOINED rows (RLS and the guard trigger enforce the same).
 */
async function ownAttendance(formData: FormData) {
  await requireUser();
  const id = attendeeIdSchema.safeParse(formData.get("attendeeId")?.toString());
  if (!id.success) return null;
  const mine = await loadMyAttendances();
  return mine.find((a) => a.attendeeId === id.data) ?? null;
}

/** Saves display name, job title, company, bio and links of the attendee's profile in one event. */
export async function saveProfile(_prev: ProfileFormState, formData: FormData): Promise<ProfileFormState> {
  const attendance = await ownAttendance(formData);
  if (!attendance) return { error: errorMessage({ code: "NW003" }) };

  const text = (key: string) => formData.get(key)?.toString() ?? "";
  const raw = {
    name: text("name"),
    jobTitle: text("jobTitle"),
    company: text("company"),
    bio: text("bio"),
    linkLabels: formData.getAll("linkLabel").map(String),
    linkUrls: formData.getAll("linkUrl").map(String),
  };
  const parsed = parseProfileInput(raw);
  if (!parsed.ok) return { errors: parsed.errors };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("attendees")
    .update({
      name: parsed.data.name,
      job_title: parsed.data.jobTitle,
      company: parsed.data.company,
      bio: parsed.data.bio,
      links: parsed.data.links,
    })
    .eq("id", attendance.attendeeId)
    .select("id");
  if (error) return { error: errorMessage(error) };
  if (!data || data.length === 0) return { error: errorMessage({ code: "NW003" }) };

  revalidatePath("/profile");
  revalidatePath("/recommendations", "layout"); // others' recommendations show your name, company and photo
  return { ok: true };
}

/**
 * Uploads a profile photo to the private bucket under <event_id>/<attendee_id>/, points
 * attendees.photo_path at it and removes the previous file. Type, size and content are checked here;
 * the bucket and its policies enforce the same limits again.
 */
export async function uploadPhoto(_prev: PhotoFormState, formData: FormData): Promise<PhotoFormState> {
  const attendance = await ownAttendance(formData);
  if (!attendance) return { error: errorMessage({ code: "NW003" }) };

  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo to upload." };

  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const check = checkPhoto({ type: file.type, size: file.size }, head);
  if (!check.ok) return { error: check.error };

  const eventId = attendance.event.id;
  const path = buildPhotoPath(eventId, attendance.attendeeId, crypto.randomUUID(), check.extension);
  const supabase = await createClient();

  const { error: uploadError } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(path, file, { contentType: check.contentType, cacheControl: "3600", upsert: false });
  if (uploadError) return { error: "The photo could not be uploaded. Please try again." };

  const { data, error } = await supabase
    .from("attendees")
    .update({ photo_path: path })
    .eq("id", attendance.attendeeId)
    .select("id");
  if (error || !data || data.length === 0) {
    await supabase.storage.from(PHOTO_BUCKET).remove([path]); // do not leave an orphan behind
    return { error: errorMessage(error ?? { code: "NW003" }) };
  }

  const previous = attendance.profile.photoPath;
  if (previous && previous !== path && isOwnPhotoPath(previous, eventId, attendance.attendeeId)) {
    await supabase.storage.from(PHOTO_BUCKET).remove([previous]); // best effort
  }

  revalidatePath("/profile");
  return { ok: true };
}

/** Removes the profile photo. */
export async function removePhoto(_prev: PhotoFormState, formData: FormData): Promise<PhotoFormState> {
  const attendance = await ownAttendance(formData);
  if (!attendance) return { error: errorMessage({ code: "NW003" }) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("attendees")
    .update({ photo_path: null })
    .eq("id", attendance.attendeeId)
    .select("id");
  if (error || !data || data.length === 0) return { error: errorMessage(error ?? { code: "NW003" }) };

  const previous = attendance.profile.photoPath;
  if (previous && isOwnPhotoPath(previous, attendance.event.id, attendance.attendeeId)) {
    await supabase.storage.from(PHOTO_BUCKET).remove([previous]); // best effort
  }

  revalidatePath("/profile");
  return { ok: true };
}

/**
 * Sets who can find the attendee in the directory: everyone, only matches, or hidden. The database
 * applies it (networking.can_see_attendee), so it takes effect for every screen at once.
 */
export async function saveVisibility(_prev: VisibilityFormState, formData: FormData): Promise<VisibilityFormState> {
  const attendance = await ownAttendance(formData);
  if (!attendance) return { error: errorMessage({ code: "NW003" }) };

  const visibility = visibilitySchema.safeParse(formData.get("visibility")?.toString());
  if (!visibility.success) return { error: visibility.error.issues[0]?.message ?? "Choose who can see your profile." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("attendees")
    .update({ visibility: visibility.data })
    .eq("id", attendance.attendeeId)
    .select("id");
  if (error) return { error: errorMessage(error) };
  if (!data || data.length === 0) return { error: errorMessage({ code: "NW003" }) };

  revalidatePath("/profile");
  revalidatePath("/directory");
  revalidatePath("/recommendations", "layout"); // visibility decides who is recommended to whom
  return { ok: true };
}
