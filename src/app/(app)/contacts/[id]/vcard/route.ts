import { z } from "zod";

import { getActiveAttendance } from "@/lib/attendee/attendance";
import { loadContacts } from "@/lib/attendee/contacts";
import { getCurrentUser } from "@/lib/auth/session";
import { buildVCard, vcardFilename } from "@/lib/domain/vcard";

// Per-user data: never cache.
export const dynamic = "force-dynamic";

function plain(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/**
 * Downloads one of the caller's contacts as a vCard: name, title, company and links only. The id is
 * the contact's attendee id and must be in the caller's own contact list for the current event (the
 * list is read through my_contacts(), which never returns an email), so anything else is a plain
 * 404 and the card can never contain an email address.
 */
export async function GET(_request: Request, { params }: RouteContext<"/contacts/[id]/vcard">): Promise<Response> {
  const { id } = await params;
  if (!(await getCurrentUser())) return plain(401, "Sign in to download a contact.");
  if (!z.uuid().safeParse(id).success) return plain(404, "Contact not found.");

  const { active } = await getActiveAttendance();
  if (!active) return plain(404, "Contact not found.");

  let contacts;
  try {
    contacts = await loadContacts(active.event.id);
  } catch {
    return plain(500, "The download failed. Please try again.");
  }
  const contact = contacts.find((c) => c.attendeeId === id);
  if (!contact) return plain(404, "Contact not found.");

  const body = buildVCard({ name: contact.name, jobTitle: contact.jobTitle, company: contact.company, links: contact.links });
  return new Response(body, {
    headers: {
      "Content-Type": "text/vcard; charset=utf-8",
      "Content-Disposition": `attachment; filename="${vcardFilename(contact.name)}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
