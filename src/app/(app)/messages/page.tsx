import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, MessagesSquare } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { AutoRefresh } from "@/components/messages/auto-refresh";
import { Page, PageHeader } from "@/components/page/page";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getActiveAttendance, getPhotoUrls } from "@/lib/attendee/attendance";
import { loadThreads } from "@/lib/attendee/messages";
import {
  formatMessageTime,
  formatUnreadCount,
  previewText,
  threadLinkLabel,
  totalUnread,
  unreadLabel,
} from "@/lib/domain/messages";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Messages" };

/**
 * /messages: the caller's conversations in the current event, newest message first, each with the
 * other person, the last message and an unread count. A conversation exists once the two people
 * share a meeting that is not cancelled (the database decides; see networking.my_message_threads).
 */
export default async function MessagesPage() {
  const { active } = await getActiveAttendance();

  if (!active) {
    return (
      <Page>
        <PageHeader title="Messages" />
        <EmptyState
          icon={CalendarDays}
          title="Join an event to send messages"
          description="You can chat with the people you have a meeting with."
          action={
            <Button asChild>
              <Link href="/">Join an event</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const { event } = active;
  const threads = await loadThreads(event.id);
  const photoUrls = await getPhotoUrls(threads.map((t) => t.photoPath));
  const unread = totalUnread(threads);
  const now = new Date();

  return (
    <Page width="narrow">
      <AutoRefresh everyMs={5000} />
      <PageHeader
        title="Messages"
        description={
          <>
            {event.name}
            {/* A polite status: when the page refreshes itself and the count changes, a screen reader says it. */}
            <span role="status">{unread > 0 ? ` · ${unreadLabel(unread)}` : ""}</span>
          </>
        }
      />

      {threads.length === 0 ? (
        <EmptyState
          icon={MessagesSquare}
          title="No conversations yet"
          description="You can message someone once your meeting with them is accepted. Find people to meet in Recommended."
          action={
            <Button asChild>
              <Link href="/recommendations">See recommended people</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-2">
          {threads.map((t) => {
            const subtitle = [t.jobTitle, t.company].filter(Boolean).join(" · ");
            const photoUrl = t.photoPath ? (photoUrls.get(t.photoPath) ?? null) : null;
            return (
              <li
                key={t.otherId}
                className="relative flex items-center gap-3 rounded-xl border bg-card p-3 transition-colors focus-within:ring-[3px] focus-within:ring-ring/50 hover:bg-accent/40 sm:p-4"
              >
                <Avatar className="size-12 text-base">
                  {photoUrl && <AvatarImage src={photoUrl} alt="" />}
                  <AvatarFallback aria-hidden="true">{initials(t.name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className={cn("truncate", t.unreadCount > 0 ? "font-semibold" : "font-medium")}>
                      <Link
                        href={`/messages/${t.otherId}`}
                        aria-label={threadLinkLabel(t.name, t.unreadCount, t.canSend)}
                        className="outline-none after:absolute after:inset-0 after:content-['']"
                      >
                        {t.name}
                      </Link>
                    </h2>
                    <div className="flex shrink-0 items-center gap-2">
                      {/* Already in the link's name, so hidden from screen readers here. */}
                      {!t.canSend && (
                        <Badge variant="outline" aria-hidden="true">
                          Closed
                        </Badge>
                      )}
                      {t.lastAt && (
                        <time dateTime={t.lastAt} className="text-xs text-muted-foreground">
                          {formatMessageTime(t.lastAt, now, event.timeZone)}
                        </time>
                      )}
                    </div>
                  </div>
                  {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
                  <p
                    className={cn(
                      "truncate text-sm",
                      t.unreadCount > 0 ? "font-medium text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {t.lastBody !== null ? previewText(t.lastBody, t.lastFromMe) : "No messages yet. Say hello!"}
                  </p>
                </div>
                {t.unreadCount > 0 && (
                  <Badge aria-hidden="true" className="shrink-0 rounded-full px-2">
                    {formatUnreadCount(t.unreadCount)}
                  </Badge>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
