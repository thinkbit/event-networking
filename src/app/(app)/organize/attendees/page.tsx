import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { CalendarDays, Search, TriangleAlert, UsersRound } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ImportInvites } from "@/components/invites/import-invites";
import { JoinCodeCard } from "@/components/invites/join-code-card";
import { ScheduleEventPicker } from "@/components/schedule/event-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { getMyOrgs, loadOrganizerEvent, loadOrganizerEvents } from "@/lib/organizer/events";
import { loadEventGroups, loadInvites } from "@/lib/organizer/invites";
import { cn } from "@/lib/utils";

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
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Attendees & invites</h1>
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
      </div>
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Attendees & invites</h1>
          <p className="text-sm text-muted-foreground">
            Who is invited to <span className="font-medium text-foreground">{event.name}</span> and who has joined.
          </p>
        </div>
        <ScheduleEventPicker events={events} selectedId={event.id} action="/organize/attendees" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              <h2>Join code</h2>
            </CardTitle>
            <CardDescription>Attendees join with this code or the invite link.</CardDescription>
          </CardHeader>
          <CardContent>
            <JoinCodeCard
              eventId={event.id}
              eventName={event.name}
              joinCode={event.joinCode}
              joinMode={event.joinMode}
              status={event.status}
              canRegenerate={canEditEvents(role)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              <h2>Import invites</h2>
            </CardTitle>
            <CardDescription>
              Upload a CSV of name, email, company and attendee group. You see a report before anything is added.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ImportInvites key={event.id} eventId={event.id} groupNames={groupNames} />
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="invite-list-heading" className="space-y-4">
        <h2 id="invite-list-heading" className="text-lg font-semibold">
          Invite list
        </h2>

        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
            {INVITE_STATUS_FILTERS.map((s) => (
              <Button key={s} asChild size="sm" variant={s === status ? "default" : "outline"}>
                <Link href={hrefFor({ status: s })} aria-current={s === status ? "page" : undefined}>
                  {FILTER_LABEL[s]}
                  <span className="tabular-nums opacity-80">({counts[s]})</span>
                </Link>
              </Button>
            ))}
          </nav>
          <form action="/organize/attendees" method="get" role="search" className="flex items-end gap-2">
            <input type="hidden" name="event" value={event.id} />
            {status !== "all" && <input type="hidden" name="status" value={status} />}
            <div className="grid gap-1.5">
              <Label htmlFor="invite-search">Search</Label>
              <Input id="invite-search" name="q" type="search" defaultValue={query} placeholder="Name, email or company" className="w-full md:w-64" maxLength={100} />
            </div>
            <Button type="submit" variant="outline" aria-label="Search the invite list">
              <Search aria-hidden="true" />
            </Button>
          </form>
        </div>

        {loadError ? (
          <EmptyState
            icon={TriangleAlert}
            title="Could not load the invite list"
            description="Something went wrong while loading this event's attendees. Refresh the page to try again."
            className="max-w-none"
          />
        ) : counts.all === 0 ? (
          <EmptyState
            icon={UsersRound}
            title="No one is invited yet"
            description="Import a CSV above to add your first invites."
            className="max-w-none"
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No matches"
            description={query ? `Nobody matches "${query}"${status !== "all" ? ` among ${FILTER_LABEL[status].toLowerCase()} attendees` : ""}.` : `No ${FILTER_LABEL[status].toLowerCase()} attendees yet.`}
            className="max-w-none"
            action={
              <Button asChild variant="outline">
                <Link href={hrefFor({ status: "all", q: "" })}>Clear filters</Link>
              </Button>
            }
          />
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {filtered.length === counts.all ? `${filtered.length} people` : `${filtered.length} of ${counts.all} people`}
              {filtered.length > shown.length && `, showing the first ${shown.length}. Search to narrow it down.`}
            </p>
            <div className="overflow-hidden rounded-xl border bg-card">
              <table className="w-full text-sm">
                <caption className="sr-only">Invite list of {event.name}</caption>
                <thead className="hidden bg-muted/50 text-left text-xs text-muted-foreground md:table-header-group">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-medium">Name</th>
                    <th scope="col" className="px-4 py-2 font-medium">Email</th>
                    <th scope="col" className="px-4 py-2 font-medium">Company</th>
                    <th scope="col" className="px-4 py-2 font-medium">Group</th>
                    <th scope="col" className="px-4 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {shown.map((item) => (
                    <tr key={item.id} className="grid grid-cols-[1fr_auto] gap-x-3 px-4 py-3 md:table-row md:p-0">
                      <td className="font-medium md:px-4 md:py-3">{item.name}</td>
                      <td className="row-start-2 truncate text-muted-foreground md:px-4 md:py-3">{item.email}</td>
                      <td className="row-start-3 text-muted-foreground md:px-4 md:py-3">
                        <span className="md:hidden">{[item.company, item.groupName].filter(Boolean).join(" · ")}</span>
                        <span className="hidden md:inline">{item.company ?? "—"}</span>
                      </td>
                      <td className="hidden text-muted-foreground md:table-cell md:px-4 md:py-3">{item.groupName ?? "—"}</td>
                      <td className="col-start-2 row-span-3 row-start-1 md:px-4 md:py-3">
                        <Badge variant={item.status === "joined" ? "default" : "outline"} className={cn(item.status === "invited" && "text-muted-foreground")}>
                          {item.status === "joined" ? "Joined" : "Invited"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
