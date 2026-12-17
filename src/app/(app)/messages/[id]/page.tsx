import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { ThreadView } from "@/components/messages/thread-view";
import { Page, PageHeader } from "@/components/page/page";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { getActiveAttendance, getPhotoUrl } from "@/lib/attendee/attendance";
import { canMessage, loadChatPartner, loadThreadMessages } from "@/lib/attendee/messages";
import { initials } from "@/lib/format";

export const metadata: Metadata = { title: "Conversation" };

/**
 * NET-07-4: when the on-screen keyboard opens, the page shrinks to the space above it (Chrome on
 * Android), so the message box, which sticks to the bottom of the screen, stays visible. Safari on
 * iOS ignores this; ThreadView lifts the box there (keyboardInset()).
 */
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

/**
 * One conversation, with the person whose attendee id is in the URL (inside the CURRENT event). An id
 * that is not a uuid, belongs to another event, is not visible to the caller (e.g. blocked), is the
 * caller's own, or has no open thread and no history is a plain 404, so the URL reveals nothing.
 * Opening it marks the thread read (done by the first poll of <ThreadView />).
 */
export default async function ConversationPage({ params }: PageProps<"/messages/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const { active } = await getActiveAttendance();
  if (!active || id === active.attendeeId) notFound();

  const partner = await loadChatPartner(active.event.id, id);
  if (!partner) notFound();

  const [messages, canSend, photoUrl] = await Promise.all([
    loadThreadMessages(active.event.id, active.attendeeId, id),
    canMessage(active.attendeeId, id),
    getPhotoUrl(partner.photoPath),
  ]);
  if (!canSend && messages.length === 0) notFound();

  const subtitle = [partner.jobTitle, partner.company].filter(Boolean).join(" · ");

  return (
    <Page width="narrow">
      <PageHeader
        title={partner.name}
        description={subtitle || undefined}
        breadcrumbs={[{ label: "Messages", href: "/messages" }, { label: partner.name }]}
        badges={
          <Avatar className="size-8 text-sm">
            {photoUrl && <AvatarImage src={photoUrl} alt="" />}
            <AvatarFallback aria-hidden="true">{initials(partner.name)}</AvatarFallback>
          </Avatar>
        }
        actions={
          <Button asChild variant="outline" size="sm" className="h-11 sm:h-8">
            <Link href={`/directory/${partner.id}`}>View profile</Link>
          </Button>
        }
      />

      <ThreadView
        eventId={active.event.id}
        meId={active.attendeeId}
        otherId={partner.id}
        otherName={partner.name}
        timeZone={active.event.timeZone}
        initialMessages={messages}
        initialCanSend={canSend}
      />
    </Page>
  );
}
