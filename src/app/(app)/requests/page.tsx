import type { Metadata } from "next";
import Link from "next/link";
import { CalendarX2, Inbox, Send, UserX } from "lucide-react";
import { z } from "zod";

import { EmptyState } from "@/components/empty-state";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { RequestDialog, RequestDialogCancel, RequestDialogMessage, REQUESTS_TITLE_ID } from "@/components/requests/request-dialog";
import { RequestForm } from "@/components/requests/request-form";
import { RequestList } from "@/components/requests/request-list";
import { ResultNotice } from "@/components/requests/result-notice";
import { StatusFilter } from "@/components/requests/status-filter";
import { Button } from "@/components/ui/button";
import { canRequestMeeting } from "@/lib/attendee/directory";
import { getActiveAttendance, type Attendance } from "@/lib/attendee/attendance";
import {
  filterByStatus,
  groupSlotsByDay,
  noticeFor,
  parseStatusFilter,
  REQUEST_STATUS_LABELS,
  type RequestView,
  splitRequests,
} from "@/lib/domain/meeting-requests";
import { loadFreeSlots, loadMyRequests, loadRecipient } from "@/lib/meetings/requests";
import type { MeetingRequestStatus } from "@/lib/supabase/types";

export const metadata: Metadata = { title: "Meeting requests" };

const NOTICES: Record<string, string> = {
  sent: "Request sent. You will see the answer here.",
  accepted: "Accepted. The meeting is booked and a table is assigned: see it under the request below and in My agenda.",
  declined: "Declined. The request is closed.",
  cancelled: "Request cancelled.",
  proposed: "New time proposed. The meeting only moves when the other person accepts.",
};

/**
 * Meeting requests of the current event: the Inbox to accept or decline, the Sent list, and the
 * request dialog (`/requests?to=<attendee id>`, the button on someone's profile) to ask someone for a
 * free slot. Everything is read through RLS; accept and decline go through the database functions.
 */
export default async function RequestsPage({ searchParams }: PageProps<"/requests">) {
  const { active } = await getActiveAttendance();
  const params = await searchParams;
  const to = z.uuid().safeParse(typeof params.to === "string" ? params.to : "");
  const notice = noticeFor(NOTICES, params.result);
  const status = parseStatusFilter(params.status);

  return (
    <Page width="narrow">
      <PageHeader
        title="Meeting requests"
        titleId={REQUESTS_TITLE_ID}
        description={
          active
            ? `Ask people for a 1:1 meeting at ${active.event.name}. When someone accepts, a free table is assigned.`
            : "Meeting requests belong to an event. Join an event to send and receive them."
        }
      />

      {notice && <ResultNotice>{notice}</ResultNotice>}

      {active ? (
        <>
          <Requests active={active} status={status} />
          {to.success && to.data !== active.attendeeId && <NewRequest active={active} toId={to.data} />}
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
    </Page>
  );
}

/** The request dialog: free times for both people, or the reason there are none. */
async function NewRequest({ active, toId }: { active: Attendance; toId: string }) {
  const recipient = await loadRecipient(active.event.id, toId);
  const allowed =
    recipient !== null && active.event.status === "open" && (await canRequestMeeting(active.attendeeId, recipient.id));

  if (!recipient || !allowed) {
    return (
      <RequestDialog
        title="Request a meeting"
        description="This person is not available for a meeting request right now."
      >
        <RequestDialogMessage
          action={
            <Button asChild className="h-11 w-full sm:h-9 sm:w-auto">
              <Link href="/directory">Browse people</Link>
            </Button>
          }
        >
          <EmptyState
            icon={UserX}
            headingLevel="h3"
            className="py-8"
            title="Not available"
            description="This can be because of the event's group rules, because the event is not open, or because the person is not visible to you."
          />
        </RequestDialogMessage>
      </RequestDialog>
    );
  }

  const slots = await loadFreeSlots(active.event.id, active.attendeeId, recipient.id);
  const days = groupSlotsByDay(slots, active.event.timeZone);
  const about = [recipient.jobTitle, recipient.company].filter(Boolean).join(" · ");
  const title = `Request a meeting with ${recipient.name}`;
  const description = (
    <>
      {about && <span className="block">{about}</span>}
      <span className="hidden sm:block">When {recipient.name} accepts, a free table is assigned automatically.</span>
    </>
  );

  return (
    <RequestDialog title={title} description={description}>
      {days.length === 0 ? (
        <RequestDialogMessage>
          <EmptyState
            icon={CalendarX2}
            headingLevel="h3"
            className="py-8"
            title="No free time slots"
            description="There is no time that is free for both of you, or you already asked for every free time. Check back later."
          />
        </RequestDialogMessage>
      ) : (
        <RequestForm toAttendeeId={recipient.id} toName={recipient.name} days={days} cancel={<RequestDialogCancel />} />
      )}
    </RequestDialog>
  );
}

async function Requests({ active, status }: { active: Attendance; status: MeetingRequestStatus | null }) {
  const requests = await loadMyRequests(active.event.id, active.attendeeId);
  const all = splitRequests(requests);
  const inbox = filterByStatus(all.inbox, status);
  const sent = filterByStatus(all.sent, status);
  const timeZone = active.event.timeZone;

  return (
    <>
      {requests.length > 0 && <StatusFilter active={status} requests={requests} />}

      <Section
        variant="plain"
        id="inbox-heading"
        title={
          <span className="flex flex-wrap items-center gap-x-2">
            <Inbox aria-hidden="true" className="size-5 text-muted-foreground" />
            Inbox
            {all.pendingInbox > 0 && (
              <span className="text-sm font-normal text-muted-foreground">({all.pendingInbox} waiting for you)</span>
            )}
          </span>
        }
      >
        {inbox.length === 0 ? (
          <ListEmpty status={status} where="inbox" />
        ) : (
          <RequestList label="Requests you received" requests={inbox} timeZone={timeZone} />
        )}
      </Section>

      <Section
        variant="plain"
        id="sent-heading"
        title={
          <span className="flex items-center gap-2">
            <Send aria-hidden="true" className="size-5 text-muted-foreground" />
            Sent
          </span>
        }
      >
        {sent.length === 0 ? (
          <ListEmpty status={status} where="sent" />
        ) : (
          <RequestList label="Requests you sent" requests={sent} timeZone={timeZone} />
        )}
      </Section>
    </>
  );
}

/** Empty Inbox or Sent: what to do next, or how to leave a filter that hides everything. */
function ListEmpty({ status, where }: { status: RequestView["status"] | null; where: "inbox" | "sent" }) {
  if (status) {
    const label = REQUEST_STATUS_LABELS[status].toLowerCase();
    return (
      <EmptyState
        icon={where === "inbox" ? Inbox : Send}
        headingLevel="h3"
        className="py-8"
        title={where === "inbox" ? `No ${label} requests in your inbox` : `No ${label} requests that you sent`}
        description="Other requests are hidden by the status filter."
        action={
          <Button asChild variant="outline" size="sm" className="h-11 sm:h-8">
            <Link href="/requests">Show all requests</Link>
          </Button>
        }
      />
    );
  }

  return where === "inbox" ? (
    <EmptyState
      icon={Inbox}
      headingLevel="h3"
      className="py-8"
      title="No requests for you yet"
      description="When someone asks you for a meeting, it shows up here. A complete profile helps the right people find you."
      action={
        <Button asChild variant="outline" size="sm" className="h-11 sm:h-8">
          <Link href="/profile">Edit profile</Link>
        </Button>
      }
    />
  ) : (
    <EmptyState
      icon={Send}
      headingLevel="h3"
      className="py-8"
      title="You have not asked anyone yet"
      description="Find someone in People or Recommended and choose Request meeting."
      action={
        <Button asChild variant="outline" size="sm" className="h-11 sm:h-8">
          <Link href="/directory">Browse people</Link>
        </Button>
      }
    />
  );
}
