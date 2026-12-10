import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Contact, SearchX, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { LeadExportForm } from "@/components/leads/lead-export-form";
import { LeadsPagination } from "@/components/leads/leads-pagination";
import { LeadsTable } from "@/components/leads/leads-table";
import { ShareNoteForm } from "@/components/leads/share-note-form";
import { Button } from "@/components/ui/button";
import { getActiveAttendance } from "@/lib/attendee/attendance";
import { parseLeadsQuery } from "@/lib/domain/leads";
import { formatCount } from "@/lib/domain/numbers";
import { loadLeads, loadMyContactNotes } from "@/lib/leads/queries";

export const metadata: Metadata = { title: "My leads" };

// Per-user data: never cache across users.
export const dynamic = "force-dynamic";

/**
 * NET-08-5 "My leads" for a sponsor or exhibitor: the people they scanned or met in a held meeting,
 * their own notes with the choice to share each with the organizers, and a CSV of their own list.
 * Everyone else sees a short explanation. The database (networking.sponsor_leads with no sponsor id
 * = "me") decides who is a sponsor and never returns anyone else's leads.
 */
export default async function MyLeadsPage({ searchParams }: PageProps<"/leads">) {
  const { active } = await getActiveAttendance();

  if (!active) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">My leads</h1>
        <EmptyState
          icon={CalendarDays}
          title="Join an event first"
          description="Sponsors and exhibitors see the people they met here, once they have joined an event."
          action={
            <Button asChild>
              <Link href="/">Join an event</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { event, attendeeId } = active;
  const { page } = parseLeadsQuery(await searchParams);
  const list = await loadLeads(event.id, null, page);

  if (!list.ok && (list.forbidden || list.notSponsor)) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">My leads</h1>
        <EmptyState
          icon={Contact}
          title="Lead lists are for sponsors and exhibitors"
          description={`You are not listed as a sponsor or exhibitor at ${event.name}. If you should be, ask the organizers to put you in the Sponsor or Exhibitor group.`}
        />
      </div>
    );
  }

  const notes = list.ok ? await loadMyContactNotes(event.id, attendeeId, list.rows.map((lead) => lead.id)) : [];
  const noteByLead = new Map(notes.filter((n) => n.note?.trim()).map((n) => [n.leadId, n]));
  const hrefFor = (p: number) => (p > 1 ? `/leads?page=${p}` : "/leads");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">My leads</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            People you scanned or met in a meeting that was held at{" "}
            <span className="font-medium text-foreground">{event.name}</span>. Your notes are private. A note goes
            into your lead list and the organizers&apos; report only when you choose to share it.
          </p>
        </div>
        {list.ok && list.total > 0 && (
          <div className="space-y-1">
            <LeadExportForm
              action="/leads/export"
              eventId={event.id}
              label="Download CSV of my leads"
              describedBy="my-lead-export-help"
            />
            <p id="my-lead-export-help" className="max-w-56 text-xs text-muted-foreground">
              Name, job title, company, how met and the notes you shared. No email.
            </p>
          </div>
        )}
      </div>

      {!list.ok ? (
        <EmptyState
          icon={TriangleAlert}
          title="Could not load your leads"
          description={list.message}
          action={
            <Button asChild variant="outline">
              <Link href="/leads">Try again</Link>
            </Button>
          }
        />
      ) : list.rows.length === 0 && page > 1 ? (
        <EmptyState
          icon={SearchX}
          title="No leads on this page"
          description="There are fewer leads than that."
          action={
            <Button asChild variant="outline">
              <Link href="/leads">Back to the first page</Link>
            </Button>
          }
        />
      ) : list.rows.length === 0 ? (
        <EmptyState
          icon={Contact}
          title="No leads yet"
          description="Scan an attendee's badge QR or hold a meeting (an organizer marks it as held) and the person appears here."
        />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {formatCount(list.total)} {list.total === 1 ? "lead" : "leads"}.
          </p>
          <LeadsTable
            rows={list.rows}
            label="My leads"
            noteColumn={{
              header: "Your note",
              cell: (lead) => {
                const mine = noteByLead.get(lead.id);
                return mine?.note ? (
                  <ShareNoteForm contactId={mine.id} note={mine.note} shared={mine.shared} who={lead.name} />
                ) : (
                  <span className="text-muted-foreground">No note</span>
                );
              },
            }}
          />
          <LeadsPagination page={page} total={list.total} hrefFor={hrefFor} />
        </div>
      )}
    </div>
  );
}
