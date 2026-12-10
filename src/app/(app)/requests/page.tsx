import type { Metadata } from "next";
import Link from "next/link";
import { CalendarX2, CircleCheck, Inbox, Send } from "lucide-react";
import { z } from "zod";

import { EmptyState } from "@/components/empty-state";
import { RequestForm } from "@/components/requests/request-form";
import { RequestList } from "@/components/requests/request-list";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { canRequestMeeting } from "@/lib/attendee/directory";
import { getActiveAttendance, type Attendance } from "@/lib/attendee/attendance";
import { groupSlotsByDay, splitRequests } from "@/lib/domain/meeting-requests";
import { loadFreeSlots, loadMyRequests, loadRecipient } from "@/lib/meetings/requests";

export const metadata: Metadata = { title: "Meeting requests" };

const NOTICES: Record<string, string> = {
  sent: "Request sent. You will see the answer here.",
  accepted: "Accepted. The meeting is booked and a table is assigned: see it under the request below.",
  declined: "Declined. The request is closed.",
};

/**
 * Meeting requests of the current event: ask someone for a free slot (/requests?to=<attendee id>,
 * the button on their profile), then an Inbox to accept or decline and a Sent list. Everything is
 * read through RLS; accept and decline go through the database functions.
 */
export default async function RequestsPage({ searchParams }: PageProps<"/requests">) {
  const { active } = await getActiveAttendance();
  const params = await searchParams;
  const to = z.uuid().safeParse(typeof params.to === "string" ? params.to : "");
  const result = typeof params.result === "string" ? params.result : "";
  const notice = NOTICES[result];

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Meeting requests</h1>
        <p className="text-sm text-muted-foreground">
          {active
            ? `Ask people for a 1:1 meeting at ${active.event.name}. When someone accepts, a free table is assigned.`
            : "Meeting requests belong to an event. Join an event to send and receive them."}
        </p>
      </div>

      {notice && (
        <p role="status" className="flex items-center gap-2 rounded-md border border-brand/30 bg-accent px-3 py-2 text-sm">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-brand" />
          {notice}
        </p>
      )}

      {active ? (
        <>
          {to.success && to.data !== active.attendeeId && <NewRequest active={active} toId={to.data} />}
          <Requests active={active} />
        </>
      ) : (
        <EmptyState
          icon={Inbox}
          title="No event yet"
          description="Join an event with its code to start meeting people."
          action={
            <Button asChild>
              <Link href="/">My events</Link>
            </Button>
          }
        />
      )}
    </div>
  );
}

async function NewRequest({ active, toId }: { active: Attendance; toId: string }) {
  const unavailable = (
    <Card>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          This person is not available for a meeting request right now. This can be because of the event&apos;s group rules
          or because the event is not open.
        </p>
        <Button asChild variant="outline" size="sm">
          <Link href="/directory">Back to people</Link>
        </Button>
      </CardContent>
    </Card>
  );

  const recipient = await loadRecipient(active.event.id, toId);
  if (!recipient || active.event.status !== "open") return unavailable;
  if (!(await canRequestMeeting(active.attendeeId, recipient.id))) return unavailable;

  const slots = await loadFreeSlots(active.event.id, active.attendeeId, recipient.id);
  const days = groupSlotsByDay(slots, active.event.timeZone);
  const subtitle = [recipient.jobTitle, recipient.company].filter(Boolean).join(" · ");

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Request a meeting with {recipient.name}</h2>
        </CardTitle>
        {subtitle && <CardDescription>{subtitle}</CardDescription>}
      </CardHeader>
      <CardContent>
        {days.length === 0 ? (
          <EmptyState
            icon={CalendarX2}
            title="No free time slots"
            description={`There is no time that is free for both of you${
              active.event.status === "open" ? ", or every slot is already requested" : ""
            }. Check back later.`}
          />
        ) : (
          <RequestForm toAttendeeId={recipient.id} toName={recipient.name} days={days} />
        )}
      </CardContent>
    </Card>
  );
}

async function Requests({ active }: { active: Attendance }) {
  const requests = await loadMyRequests(active.event.id, active.attendeeId);
  const { inbox, sent, pendingInbox } = splitRequests(requests);
  const timeZone = active.event.timeZone;

  return (
    <>
      <section aria-labelledby="inbox-heading" className="space-y-3">
        <h2 id="inbox-heading" className="flex items-center gap-2 text-lg font-semibold">
          <Inbox aria-hidden="true" className="size-5 text-muted-foreground" />
          Inbox
          {pendingInbox > 0 && <span className="text-sm font-normal text-muted-foreground">({pendingInbox} waiting for you)</span>}
        </h2>
        {inbox.length === 0 ? (
          <p className="rounded-xl border border-dashed bg-card px-4 py-6 text-center text-sm text-muted-foreground">
            No requests for you yet. Complete your profile so the right people find you.
          </p>
        ) : (
          <RequestList label="Requests you received" requests={inbox} timeZone={timeZone} />
        )}
      </section>

      <section aria-labelledby="sent-heading" className="space-y-3">
        <h2 id="sent-heading" className="flex items-center gap-2 text-lg font-semibold">
          <Send aria-hidden="true" className="size-5 text-muted-foreground" />
          Sent
        </h2>
        {sent.length === 0 ? (
          <p className="rounded-xl border border-dashed bg-card px-4 py-6 text-center text-sm text-muted-foreground">
            You have not asked anyone yet.{" "}
            <Link href="/directory" className="font-medium text-foreground underline underline-offset-4">
              Browse people
            </Link>{" "}
            and choose Request meeting.
          </p>
        ) : (
          <RequestList label="Requests you sent" requests={sent} timeZone={timeZone} />
        )}
      </section>
    </>
  );
}
