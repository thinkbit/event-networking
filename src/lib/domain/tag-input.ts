/**
 * Server-side input validation for NET-03 tag actions (zod). Pure, no I/O.
 * Use in server actions before touching the database; RLS and triggers are still the real check.
 */

import { z } from "zod";

import { MAX_TAGS_PER_KIND, normalizeTagName, TAG_NAME_MAX, tagPickMessage } from "./tags";

/** Any 8-4-4-4-12 hex id (database uuids). */
const id = z.guid({ message: "Invalid id." });

export const tagNameSchema = z
  .string({ message: "Enter a name." })
  .transform(normalizeTagName)
  .pipe(
    z
      .string()
      .min(1, { message: "Enter a name." })
      .max(TAG_NAME_MAX, { message: `Use at most ${TAG_NAME_MAX} characters.` }),
  );

export const createCategoryInput = z.object({ eventId: id, name: tagNameSchema });
export const renameCategoryInput = z.object({ id, name: tagNameSchema });
export const createTagInput = z.object({ eventId: id, categoryId: id, name: tagNameSchema });
export const renameTagInput = z.object({ id, name: tagNameSchema });
export const moveInput = z.object({ id, direction: z.enum(["up", "down"]) });
export const archiveTagInput = z.object({ id, archived: z.boolean() });

const tagIds = (kind: "interest" | "offer" | "seek") =>
  z
    .array(id)
    .transform((ids) => [...new Set(ids)])
    .pipe(
      z.array(z.string()).max(MAX_TAGS_PER_KIND, {
        message: tagPickMessage({ code: "too_many", kind, count: MAX_TAGS_PER_KIND + 1 }),
      }),
    );

/** Body of the "save my tags" action. Archived/unknown tags are checked against the database. */
export const setMyTagsInput = z
  .object({
    eventId: id,
    interest: tagIds("interest"),
    offer: tagIds("offer"),
    seek: tagIds("seek"),
  })
  .superRefine((value, ctx) => {
    const seeks = new Set(value.seek);
    const both = value.offer.find((tagId) => seeks.has(tagId));
    if (both) {
      ctx.addIssue({
        code: "custom",
        path: ["offer"],
        message: tagPickMessage({ code: "offer_and_seek", tagId: both }),
      });
    }
  });

export type SetMyTagsInput = z.infer<typeof setMyTagsInput>;

const FALLBACK_MESSAGE = "Check the form and try again.";

/** zod's own wording for a payload that is the wrong shape ("Invalid input: expected object, received undefined"). */
const LIBRARY_WORDING = /^(Invalid input|Invalid option|Too small|Too big|Unrecognized key|Invalid string|Invalid number)\b/;

/**
 * First issue message of a failed parse, for showing in a form. Messages written in this module
 * are shown as they are; the library's own wording (a missing field, a value of the wrong type,
 * a hand-made request) names internals and means nothing to a person, so it becomes one plain line.
 */
export function firstIssue(error: z.ZodError): string {
  const message = error.issues[0]?.message;
  return !message || LIBRARY_WORDING.test(message) ? FALLBACK_MESSAGE : message;
}
