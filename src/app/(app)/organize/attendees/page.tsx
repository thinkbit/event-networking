import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { CalendarDays, CheckCircle2, Mail, Search, UsersRound } from "lucide-react";

import { CompanyBadge } from "@/components/brand/company-badge";
import { GroupBadge } from "@/components/brand/group-badge";
import { PersonAvatar } from "@/components/brand/person-avatar";
import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { EventPicker } from "@/components/event-picker";
import { FilterNav } from "@/components/filter-nav";
import { Field } from "@/components/forms/form";
import { ImportInvites } from "@/components/invites/import-invites";
import { JoinCodeCard } from "@/components/invites/join-code-card";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTIONS } from "@/config/copy";
import { ACTIVE_EVENT_COOKIE, pickActiveEventId } from "@/lib/active-event";
import { canEditEvents } from "@/lib/domain/events";
import {
  INVITE_STATUS_FILTERS,
  countInvites,
  filterInvites,
  parseInviteQuery,
  parseInviteStatusFilter,
  type InviteListItem,
  type InviteStatusFilter,
} from "@/lib/domain/invite-import";
import { formatEventDateTime } from "@/lib/format";
import { getMyOrgs, loadOrganizerEvent, loadOrganizerEvents } from "@/lib/organizer/events";
import { loadEventGroups, loadInvites } from "@/lib/organizer/invites";

export const metadata: Metadata = { title: "Attendees & invites" };

/** Rows rendered at once; the counts and search always cover the whole list. */
const SHOWN_LIMIT = 500;

const FILTER_LABEL: Record<InviteStatusFilter, string> = { all: "All", invited: "Invited", joined: "Joined" };

export default async function AttendeesPage({ searchParams }: PageProps<"/organize/attendees">) {
  const params = await searchParams;
  const orgs = await getMyOrgs();
  const events = await loadOrganizerEvents(orgs.map((o) => o.orgId));
  const requested = typeof params.event === "string" ? params.event : null;
  const cookieStore = await cookies();
  const eventId =
    requested && events.some((e) => e.id === requested)
      ? requested
      : pickActiveEventId(cookieStore.get(ACTIVE_EVENT_COOKIE)?.value, events);
  const found = eventId ? await loadOrganizerEvent(eventId) : null;

  if (!found) {
    return (
      <Page>
        <PageHeader title="Attendees & invites" />
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          description="Create an event first, then import its invite list."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const { event, role } = found;
  const query = parseInviteQuery(params.q);
  const status = parseInviteStatusFilter(params.status);

  let invites: InviteListItem[] = [];
  let groupNames: string[] = [];
  let loadError = false;
  try {
    const [list, groups] = await Promise.all([loadInvites(event.id), loadEventGroups(event.id)]);
    invites = list;
    groupNames = groups.map((g) => g.name);
  } catch {
    loadError = true;
  }
  const counts = countInvites(invites);
  const filtered = filterInvites(invites, query, status);
  const shown = filtered.slice(0, SHOWN_LIMIT);

  const hrefFor = (next: { status?: InviteStatusFilter; q?: string }) => {
    const sp = new URLSearchParams({ event: event.id });
    const q = next.q ?? query;
    const s = next.status ?? status;
    if (q) sp.set("q", q);
    if (s !== "all") sp.set("status", s);
    return `/organize/attendees?${sp.toString()}`;
  };

  return (
    <Page>
      <PageHeader
        title="Attendees & invites"
        description={
          <>
            Who is invited to <span className="font-medium text-foreground">{event.name}</span> and who has joined.
          </>
        }
        actions={<EventPicker events={events} selectedId={event.id} action="/organize/attendees" />}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Join code" description="Attendees join with this code or the invite link.">
          <JoinCodeCard
            eventId={event.id}
            eventName={event.name}
            joinCode={event.joinCode}
            joinMode={event.joinMode}
            status={event.status}
            canRegenerate={canEditEvents(role)}
          />
        </Section>

        <Section
          title="Import invites"
          description="Upload a CSV of name, email, company and attendee group. You see a report before anything is added."
        >
          <ImportInvites key={event.id} eventId={event.id} groupNames={groupNames} />
        </Section>
      </div>

      <Section variant="plain" id="invite-list-heading" title="Invite list">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <FilterNav
            label="Filter by status"
            items={INVITE_STATUS_FILTERS.map((s) => ({
              key: s,
              label: FILTER_LABEL[s],
              href: hrefFor({ status: s }),
              active: s === status,
              count: counts[s],
            }))}
          />
          <form action="/organize/attendees" method="get" role="search" className="flex w-full items-end gap-2 md:w-auto">
            <input type="hidden" name="event" value={event.id} />
            {status !== "all" && <input type="hidden" name="status" value={status} />}
            <Field id="invite-search" label={ACTIONS.search} className="min-w-0 flex-1 md:flex-none">
              <Input name="q" type="search" defaultValue={query} placeholder="Name, email or company" className="w-full md:w-64" maxLength={100} />
            </Field>
            <Button type="submit" variant="outline" aria-label="Search the invite list">
              <Search aria-hidden="true" />
            </Button>
          </form>
        </div>

        {loadError ? (
          <ErrorBlock
            title="Could not load the invite list"
            description="Something went wrong while loading this event's attendees. Refresh the page to try again."
          />
        ) : counts.all === 0 ? (
          <EmptyState
            icon={UsersRound}
            title="No one is invited yet"
            description="Import a CSV above to add your first invites."
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No matches"
            description={query ? `Nobody matches "${query}"${status !== "all" ? ` among ${FILTER_LABEL[status].toLowerCase()} attendees` : ""}.` : `No ${FILTER_LABEL[status].toLowerCase()} attendees yet.`}
            action={
              <Button asChild variant="outline">
                <Link href={hrefFor({ status: "all", q: "" })}>{ACTIONS.clearFilters}</Link>
              </Button>
            }
          />
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {filtered.length === counts.all ? `${filtered.length} people` : `${filtered.length} of ${counts.all} people`}
              {filtered.length > shown.length ? `, showing the first ${shown.length}. Search to narrow it down.` : "."}
              {counts.joined > 0 && ` Join times are in ${event.timeZone.replaceAll("_", " ")}.`}
            </p>
            {/* On a phone each row becomes a small card (name, email, company, status); from md up it is a table. */}
            <Table label={`Invite list of ${event.name}`} scroll={false}>
              <TableHeader className="hidden md:table-header-group">
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Company</TableHead>
                  <TableHead>Group</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((item) => (
                  <TableRow key={item.id} className="grid grid-cols-[1fr_auto] gap-x-3 px-4 py-3 md:table-row md:p-0">
                    <TableCell className="p-0 font-semibold md:px-4 md:py-3">
                      <span className="flex items-center gap-2.5">
                        <PersonAvatar seed={item.id} className="size-8" />
                        {item.name}
                      </span>
                    </TableCell>
                    <TableCell className="row-start-2 break-all p-0 text-muted-foreground md:px-4 md:py-3">{item.email}</TableCell>
                    <TableCell className="row-start-3 p-0 text-muted-foreground md:px-4 md:py-3">
                      <span className="md:hidden">{[item.company, item.groupName].filter(Boolean).join(" · ")}</span>
                      <span className="hidden md:inline">{item.company ? <CompanyBadge name={item.company} /> : "—"}</span>
                    </TableCell>
                    <TableCell className="hidden p-0 text-muted-foreground md:table-cell md:px-4 md:py-3">
                      {item.groupName ? <GroupBadge name={item.groupName} /> : "—"}
                    </TableCell>
                    <TableCell className="col-start-2 row-span-3 row-start-1 p-0 md:px-4 md:py-3">
                      <Badge variant={item.status === "joined" ? "green" : "blue"}>
                        {item.status === "joined" ? <CheckCircle2 aria-hidden="true" /> : <Mail aria-hidden="true" />}
                        {item.status === "joined" ? "Joined" : "Invited"}
                      </Badge>
                      {item.status === "joined" && item.joinedAt && (
                        <span className="mt-1 block text-xs text-muted-foreground">{formatEventDateTime(item.joinedAt, event.timeZone)}</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>
    </Page>
  );
}
