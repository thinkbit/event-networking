import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, CheckCircle2, Contact, Download, QrCode as QrIcon, UserPlus } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { NoteEditor } from "@/components/contacts/note-editor";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getActiveAttendance, getPhotoUrls } from "@/lib/attendee/attendance";
import { loadContacts } from "@/lib/attendee/contacts";
import { CONTACT_SOURCE_LABELS } from "@/lib/domain/contacts";
import { isSafeLinkUrl } from "@/lib/domain/profile-input";
import { initials } from "@/lib/format";

export const metadata: Metadata = { title: "Contacts & badge" };

/**
 * /contacts: the people the caller saved in the current event (by scanning a badge, or because a
 * meeting was held), each with a private note and a vCard download. Notes are visible only to the
 * person who saved the contact (RLS).
 */
export default async function ContactsPage({ searchParams }: PageProps<"/contacts">) {
  const { active } = await getActiveAttendance();
  const { result } = await searchParams;

  if (!active) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Contacts &amp; badge</h1>
        <EmptyState
          icon={CalendarDays}
          title="Join an event to use your badge and contacts"
          description="Your badge QR and the people you save belong to the event you have joined."
          action={
            <Button asChild>
              <Link href="/">Join an event</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const contacts = await loadContacts(active.event.id);
  const photoUrls = await getPhotoUrls(contacts.map((c) => c.photoPath));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">My contacts</h1>
          <p className="text-sm text-muted-foreground">
            {active.event.name}
            {contacts.length > 0 && ` · ${contacts.length} ${contacts.length === 1 ? "contact" : "contacts"}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/contacts/badge">
              <QrIcon aria-hidden="true" />
              My badge
            </Link>
          </Button>
          <Button asChild>
            <Link href="/contacts/add">
              <UserPlus aria-hidden="true" />
              Add contact
            </Link>
          </Button>
        </div>
      </div>

      {result === "saved" && (
        <p role="status" className="flex items-center gap-2 rounded-xl border bg-accent/40 p-3 text-sm">
          <CheckCircle2 aria-hidden="true" className="size-4 text-brand" />
          Contact saved. You can add a private note below.
        </p>
      )}

      {contacts.length === 0 ? (
        <EmptyState
          icon={Contact}
          title="No contacts yet"
          description="People you meet are added here when your meeting is held. You can also scan someone's badge QR, or type their badge code."
          action={
            <Button asChild>
              <Link href="/contacts/add">Add a contact</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-3">
          {contacts.map((c) => {
            const subtitle = [c.jobTitle, c.company].filter(Boolean).join(" · ");
            const photoUrl = c.photoPath ? (photoUrls.get(c.photoPath) ?? null) : null;
            return (
              <li key={c.contactId} className="space-y-4 rounded-xl border bg-card p-4">
                <div className="flex items-start gap-3">
                  <Avatar className="size-12 text-base">
                    {photoUrl && <AvatarImage src={photoUrl} alt="" />}
                    <AvatarFallback aria-hidden="true">{initials(c.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-medium break-words">{c.name}</h2>
                    {subtitle && <p className="text-sm break-words text-muted-foreground">{subtitle}</p>}
                    <div className="mt-1.5">
                      <Badge variant="outline">{CONTACT_SOURCE_LABELS[c.source]}</Badge>
                    </div>
                  </div>
                  <Button asChild variant="outline" size="sm" className="shrink-0">
                    <a href={`/contacts/${c.attendeeId}/vcard`} download>
                      <Download aria-hidden="true" />
                      vCard
                      <span className="sr-only"> for {c.name}</span>
                    </a>
                  </Button>
                </div>

                {c.links.length > 0 && (
                  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {c.links
                      .filter((l) => isSafeLinkUrl(l.url))
                      .map((l) => (
                        <li key={l.url}>
                          <a
                            href={l.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-foreground underline underline-offset-4"
                          >
                            {l.label || l.url}
                            <span className="sr-only"> (opens in a new tab)</span>
                          </a>
                        </li>
                      ))}
                  </ul>
                )}

                <NoteEditor contactId={c.contactId} contactName={c.name} initialNote={c.note} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
