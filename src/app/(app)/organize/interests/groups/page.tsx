import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Search, UsersRound } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { EventPicker } from "@/components/event-picker";
import { FilterNav } from "@/components/filter-nav";
import { Field } from "@/components/forms/form";
import { AssignGroupSelect } from "@/components/interests/assign-group-select";
import { GroupManager } from "@/components/interests/group-manager";
import { GroupRulesGrid } from "@/components/interests/group-rules-grid";
import { InterestsTabs } from "@/components/interests/interests-tabs";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Pagination } from "@/components/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { ACTIONS } from "@/config/copy";
import { requireOrganizer } from "@/lib/auth/session";
import {
  ASSIGNMENT_PAGE_SIZE,
  ASSIGNMENT_SEARCH_MAX,
  assignmentHref,
  countByGroup,
  describeRules,
  pageAssignments,
  parseAssignmentQuery,
  ruleStatus,
} from "@/lib/domain/groups";
import { getManagedEventContext } from "@/lib/interests/context";
import { canEditGroupSetup, loadGroupSetup, type GroupSetup } from "@/lib/organizer/groups";

export const metadata: Metadata = { title: "Groups & rules" };

/**
 * NET-03-2: an event's attendee groups, the rules of which group may request meetings with which,
 * and the list to put each attendee in one group. Owners and admins change groups and rules (RLS:
 * can_configure_event, bug #90); staff see them read-only. Any org role may assign attendees
 * (RLS: can_manage_event).
 */
export default async function GroupsPage({ searchParams }: PageProps<"/organize/interests/groups">) {
  const user = await requireOrganizer();
  const params = await searchParams;
  const { events, eventId } = await getManagedEventContext(user.id, typeof params.event === "string" ? params.event : null);

  if (!eventId) {
    return (
      <Page>
        <PageHeader title="Groups & rules" />
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          description="Create an event first, then define its attendee groups and who may meet whom."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const current = events.find((e) => e.id === eventId);
  let setup: GroupSetup | null = null;
  let canEdit = false;
  try {
    [setup, canEdit] = await Promise.all([loadGroupSetup(eventId), canEditGroupSetup(eventId)]);
  } catch {
    setup = null;
  }

  return (
    <Page>
      <PageHeader
        title="Groups & rules"
        description={
          <>
            Attendee groups of <span className="font-medium text-foreground">{current?.name}</span> and which groups
            may request meetings with which. The database checks every request against these rules.
          </>
        }
        actions={<EventPicker events={events} selectedId={eventId} action="/organize/interests/groups" />}
      />
      <InterestsTabs current="groups" eventId={eventId} />

      {setup ? (
        <GroupsBody eventId={eventId} setup={setup} params={params} canEdit={canEdit} />
      ) : (
        <ErrorBlock
          title="Could not load the groups"
          description="Something went wrong while loading this event's groups, rules and attendees. Refresh the page to try again."
        />
      )}
    </Page>
  );
}

function GroupsBody({
  eventId,
  setup,
  params,
  canEdit,
}: {
  eventId: string;
  setup: GroupSetup;
  params: Record<string, string | string[] | undefined>;
  canEdit: boolean;
}) {
  const { groups, rules, attendees } = setup;
  const counts = countByGroup(attendees);
  const status = ruleStatus(rules, attendees);
  const summary = describeRules(groups, rules);

  return (
    <>
      {!canEdit && (
        <Notice title="View only">
          Only owners and admins of the organization change groups and rules. You can still put attendees in a group
          below.
        </Notice>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Section
          title="Groups"
          description="Each attendee is in one group. Renaming a group keeps its members and rules."
          id="groups-heading"
        >
          <GroupManager
            eventId={eventId}
            groups={groups}
            rules={rules}
            memberCounts={Object.fromEntries(counts)}
            canEdit={canEdit}
          />
        </Section>

        <Section
          title="Who may request whom"
          description="Rows send the request, columns receive it. Tick both directions to let two groups ask each other."
          id="rules-heading"
          contentClassName="space-y-4"
        >
          {groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">Add groups first, then tick which group may request meetings with which.</p>
          ) : (
            <>
              {status.mode === "open" ? (
                <Notice title="No rules yet">
                  Everyone may request a meeting with everyone. Tick a box to allow only the pairs you choose.
                </Notice>
              ) : status.ungrouped > 0 ? (
                <Notice variant="warning" title={`${status.ungrouped} ${status.ungrouped === 1 ? "person has" : "people have"} no group`}>
                  While the event has rules, people without a group cannot send or receive meeting requests.{" "}
                  <Link href={assignmentHref(eventId, { group: "none" })} className="font-medium underline underline-offset-4">
                    Assign them
                  </Link>
                </Notice>
              ) : null}
              <GroupRulesGrid eventId={eventId} groups={groups} rules={rules} canEdit={canEdit} />
              <p className="text-sm text-muted-foreground">
                Changes apply to new requests at once. Pending requests stay; they can be accepted only while the rule
                still allows them.
              </p>
              {summary.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-medium">Allowed now</h3>
                  <ul className="flex flex-wrap gap-2" aria-label="Allowed group pairs">
                    {summary.map((line) => (
                      <li key={line}>
                        <Badge variant="secondary">{line}</Badge>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </Section>
      </div>

      <AssignSection eventId={eventId} setup={setup} counts={counts} params={params} />
    </>
  );
}

function AssignSection({
  eventId,
  setup,
  counts,
  params,
}: {
  eventId: string;
  setup: GroupSetup;
  counts: Map<string, number>;
  params: Record<string, string | string[] | undefined>;
}) {
  const { groups, attendees } = setup;
  const query = parseAssignmentQuery(params, groups.map((g) => g.id));
  const page = pageAssignments(attendees, query);
  const groupName = new Map(groups.map((g) => [g.id, g.name]));

  const filterItems = [
    { key: "all", label: "All", href: assignmentHref(eventId, { q: query.q }), active: query.group === "", count: attendees.length },
    ...groups.map((g) => ({
      key: g.id,
      label: g.name,
      href: assignmentHref(eventId, { q: query.q, group: g.id }),
      active: query.group === g.id,
      count: counts.get(g.id) ?? 0,
    })),
    {
      key: "none",
      label: "No group",
      href: assignmentHref(eventId, { q: query.q, group: "none" }),
      active: query.group === "none",
      count: counts.get("none") ?? 0,
    },
  ];

  return (
    <Section
      variant="plain"
      id="assign"
      title="Assign attendees"
      description="Pick a group for each invited or joined attendee. The change saves at once."
    >
      {attendees.length === 0 ? (
        <EmptyState
          icon={UsersRound}
          headingLevel="h3"
          title="No one is invited yet"
          description="Import the invite list first; you can set each person's group there with the CSV's group column, or here."
          action={
            <Button asChild variant="outline">
              <Link href={`/organize/attendees?event=${eventId}`}>Go to attendees & invites</Link>
            </Button>
          }
        />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={UsersRound}
          headingLevel="h3"
          title="Add a group first"
          description="Once the event has groups, you can put each attendee in one of them here."
        />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <FilterNav label="Filter by group" items={filterItems} />
            <form action="/organize/interests/groups" method="get" role="search" className="flex w-full items-end gap-2 lg:w-auto">
              <input type="hidden" name="event" value={eventId} />
              {query.group && <input type="hidden" name="group" value={query.group} />}
              <Field id="assign-search" label={ACTIONS.search} className="min-w-0 flex-1 lg:flex-none">
                <Input
                  name="q"
                  type="search"
                  defaultValue={query.q}
                  placeholder="Name, email or company"
                  className="w-full lg:w-64"
                  maxLength={ASSIGNMENT_SEARCH_MAX}
                />
              </Field>
              <Button type="submit" variant="outline" aria-label="Search attendees">
                <Search aria-hidden="true" />
              </Button>
            </form>
          </div>

          {page.total === 0 ? (
            <EmptyState
              icon={Search}
              headingLevel="h3"
              title="No matches"
              description={
                query.q
                  ? `Nobody matches "${query.q}"${query.group ? " in this filter" : ""}.`
                  : query.group === "none"
                    ? "Everyone has a group."
                    : `No one is in ${groupName.get(query.group) ?? "this group"} yet.`
              }
              action={
                <Button asChild variant="outline">
                  <Link href={assignmentHref(eventId, {})}>{ACTIONS.clearFilters}</Link>
                </Button>
              }
            />
          ) : (
            <>
              <ul className="divide-y rounded-xl border bg-card" aria-label="Attendees and their groups">
                {page.items.map((person) => (
                  <li key={person.id} className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        <span className="break-words">{person.name}</span>
                        {person.status === "invited" && <Badge variant="outline">Invited</Badge>}
                      </p>
                      <p className="text-sm break-all text-muted-foreground">
                        {person.email}
                        {person.company ? ` · ${person.company}` : ""}
                      </p>
                    </div>
                    <AssignGroupSelect
                      key={`${person.id}:${person.groupId ?? ""}`}
                      eventId={eventId}
                      attendeeId={person.id}
                      attendeeName={person.name}
                      groupId={person.groupId}
                      groups={groups}
                    />
                  </li>
                ))}
              </ul>
              <Pagination
                label="Attendee pages"
                page={page.page}
                pageCount={page.pageCount}
                hrefFor={(n) => assignmentHref(eventId, { ...query, page: n })}
                summary={`Showing ${(page.page - 1) * ASSIGNMENT_PAGE_SIZE + 1}–${(page.page - 1) * ASSIGNMENT_PAGE_SIZE + page.items.length} of ${page.total} people`}
              />
            </>
          )}
        </div>
      )}
    </Section>
  );
}
