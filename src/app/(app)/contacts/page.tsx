import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Contact, Download, QrCode as QrIcon, UserPlus } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { NoteEditor } from "@/components/contacts/note-editor";
import { ResultNotice } from "@/components/requests/result-notice";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Page, PageHeader } from "@/components/page/page";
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
      <Page>
        <PageHeader title="Contacts & badge" />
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
      </Page>
    );
  }

  const contacts = await loadContacts(active.event.id);
  const photoUrls = await getPhotoUrls(contacts.map((c) => c.photoPath));

  return (
    <Page width="narrow">
      <PageHeader
        title="My contacts"
        description={`${active.event.name}${contacts.length > 0 ? ` · ${contacts.length} ${contacts.length === 1 ? "contact" : "contacts"}` : ""}`}
        actions={
          <>
            <Button asChild variant="outline" className="h-11 sm:h-9">
              <Link href="/contacts/badge">
                <QrIcon aria-hidden="true" />
                My badge
              </Link>
            </Button>
            <Button asChild className="h-11 sm:h-9">
              <Link href="/contacts/add">
                <UserPlus aria-hidden="true" />
                Add contact
              </Link>
            </Button>
          </>
        }
      />

      {/* The shared notice of the other modules: it takes focus, so a screen reader says the save worked. */}
      {result === "saved" && <ResultNotice>Contact saved. You can add a private note below.</ResultNotice>}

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
                  <Button asChild variant="outline" size="sm" className="h-11 shrink-0 sm:h-8">
                    <a href={`/contacts/${c.attendeeId}/vcard`} download aria-label={`Download vCard for ${c.name}`}>
                      <Download aria-hidden="true" />
                      <span className="hidden sm:inline">Download vCard</span>
                      <span className="sm:hidden">vCard</span>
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
    </Page>
  );
}
