/**
 * Attendee profile completeness (NET-02 completeness meter, NET-08 "profiles completed").
 * Pure function, no I/O.
 */

export type ProfileForCompleteness = {
  name?: string | null;
  jobTitle?: string | null;
  company?: string | null;
  bio?: string | null;
  photoPath?: string | null;
  links?: ReadonlyArray<unknown> | null;
  /** Number of tags picked per kind (networking.attendee_tags). */
  tagCounts?: { interest?: number; offer?: number; seek?: number } | null;
};

export type ProfileItemKey = "name" | "job_title" | "company" | "bio" | "photo" | "links" | "interests" | "intents";

export type ProfileItem = { key: ProfileItemKey; label: string; done: boolean };

export type ProfileCompleteness = {
  /** 0-100, rounded to a whole number. */
  percent: number;
  items: ProfileItem[];
  /** Labels of the items still missing, in display order. */
  missing: string[];
};

/** A bio shorter than this does not count (it would not help anyone decide to meet). */
export const MIN_BIO_LENGTH = 20;

/** "Complete" threshold used for organizer stats. */
export const COMPLETE_PROFILE_PERCENT = 100;

const filled = (value: string | null | undefined) => (value ?? "").trim().length > 0;

/**
 * Eight equally weighted items: name, job title, company, bio (>= 20 chars), photo, at least one
 * link, at least one interest, and at least one offer or seek ("what I offer / look for").
 */
export function profileCompleteness(profile: ProfileForCompleteness): ProfileCompleteness {
  const tags = profile.tagCounts ?? {};
  const items: ProfileItem[] = [
    { key: "name", label: "Name", done: filled(profile.name) },
    { key: "job_title", label: "Job title", done: filled(profile.jobTitle) },
    { key: "company", label: "Company", done: filled(profile.company) },
    { key: "bio", label: `Short bio (${MIN_BIO_LENGTH}+ characters)`, done: (profile.bio ?? "").trim().length >= MIN_BIO_LENGTH },
    { key: "photo", label: "Photo", done: filled(profile.photoPath) },
    { key: "links", label: "A link (website or social)", done: (profile.links?.length ?? 0) > 0 },
    { key: "interests", label: "At least one interest", done: (tags.interest ?? 0) > 0 },
    {
      key: "intents",
      label: "What you offer or are looking for",
      done: (tags.offer ?? 0) > 0 || (tags.seek ?? 0) > 0,
    },
  ];
  const done = items.filter((i) => i.done).length;
  return {
    percent: Math.round((done / items.length) * 100),
    items,
    missing: items.filter((i) => !i.done).map((i) => i.label),
  };
}

export function isProfileComplete(profile: ProfileForCompleteness): boolean {
  return profileCompleteness(profile).percent >= COMPLETE_PROFILE_PERCENT;
}
