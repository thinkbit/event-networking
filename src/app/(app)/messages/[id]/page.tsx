import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { ThreadView } from "@/components/messages/thread-view";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { getActiveAttendance, getPhotoUrl } from "@/lib/attendee/attendance";
import { canMessage, loadChatPartner, loadThreadMessages } from "@/lib/attendee/messages";
import { initials } from "@/lib/format";

export const metadata: Metadata = { title: "Conversation" };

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
    <div className="mx-auto max-w-3xl space-y-4">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/messages">
          <ArrowLeft aria-hidden="true" />
          All messages
        </Link>
      </Button>

      <div className="flex items-center gap-3">
        <Avatar className="size-12 text-base">
          {photoUrl && <AvatarImage src={photoUrl} alt="" />}
          <AvatarFallback aria-hidden="true">{initials(partner.name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight">
            <Link href={`/directory/${partner.id}`} className="rounded-sm outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
              {partner.name}
            </Link>
          </h1>
          {subtitle && <p className="truncate text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>

      <ThreadView
        eventId={active.event.id}
        meId={active.attendeeId}
        otherId={partner.id}
        otherName={partner.name}
        timeZone={active.event.timeZone}
        initialMessages={messages}
        initialCanSend={canSend}
      />
    </div>
  );
}
