import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Contact, SearchX, TriangleAlert } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { EmptyState } from "@/components/empty-state";
import { LeadExportForm } from "@/components/leads/lead-export-form";
import { LeadsPagination } from "@/components/leads/leads-pagination";
import { LeadsTable } from "@/components/leads/leads-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireOrganizer } from "@/lib/auth/session";
import { leadsHref, parseLeadsQuery, sponsorLabel } from "@/lib/domain/leads";
import { formatCount } from "@/lib/domain/numbers";
import { loadLeads, loadSponsorSummaries } from "@/lib/leads/queries";
import { resolveOrganizerEvent } from "@/lib/meetings/event";

export const metadata: Metadata = { title: "Sponsor lead report" };

// Per-user, per-request data: never cache across users.
export const dynamic = "force-dynamic";

const idSchema = z.uuid();

/**
 * NET-08-5 lead report of one sponsor or exhibitor: who they scanned or met, with the notes they
 * chose to share. Any org role can read it; the CSV is for owners and admins (it is an export, so it
 * is logged). The database (networking.sponsor_leads) re-checks every read.
 */
export default async function SponsorLeadReportPage({ params, searchParams }: PageProps<"/organize/leads/[sponsor]">) {
  await requireOrganizer();
  const { sponsor } = await params;
  // A malformed id and an attendee who is not a sponsor look the same: not found.
  if (!idSchema.safeParse(sponsor).success) notFound();
  const sponsorId = sponsor.toLowerCase();

  const { eventId: requestedEvent, page } = parseLeadsQuery(await searchParams);
  const resolved = await resolveOrganizerEvent(requestedEvent);
  if (resolved.kind === "none") notFound();
  const { event, role } = resolved;

  const [summaries, list] = await Promise.all([loadSponsorSummaries(event.id), loadLeads(event.id, sponsorId, page)]);
  if (!list.ok && list.forbidden) redirect("/forbidden");
  if (!list.ok && list.notSponsor) notFound();

  const summary = summaries.ok ? summaries.sponsors.find((s) => s.id === sponsorId) : undefined;
  if (summaries.ok && !summary) notFound();
  const title = summary ? sponsorLabel(summary) : "Sponsor";
  const canExport = role === "owner" || role === "admin";
  const backHref = `/organize/leads?event=${event.id}`;

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href={backHref}>
          <ArrowLeft aria-hidden="true" />
          All sponsors
        </Link>
      </Button>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Leads of {title}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {summary && <Badge variant="secondary">{summary.groupName}</Badge>}
            <span>
              {summary?.company?.trim() ? `${summary.name} · ` : ""}
              {event.name}
            </span>
          </p>
          {summary && (
            <p className="text-sm text-muted-foreground">
              {formatCount(summary.leads)} {summary.leads === 1 ? "lead" : "leads"}: {formatCount(summary.scanned)}{" "}
              scanned, {formatCount(summary.met)} met in a held meeting, {formatCount(summary.sharedNotes)} shared{" "}
              {summary.sharedNotes === 1 ? "note" : "notes"}.
            </p>
          )}
        </div>
        {canExport && (
          <div className="space-y-1">
            <LeadExportForm
              action="/organize/leads/export"
              eventId={event.id}
              sponsorId={sponsorId}
              label={`Download CSV of the leads of ${title}`}
              describedBy="lead-export-help"
            />
            <p id="lead-export-help" className="max-w-56 text-xs text-muted-foreground">
              Name, job title, company, how met and shared notes. No email. The download is recorded in the audit log.
            </p>
          </div>
        )}
      </div>

      {!canExport && (
        <p className="text-sm text-muted-foreground">
          Only organization owners and admins can download the CSV. Staff can read the report.
        </p>
      )}

      {!list.ok ? (
        <EmptyState
          icon={TriangleAlert}
          title="Could not load the leads"
          description={list.message}
          action={
            <Button asChild variant="outline">
              <Link href={leadsHref(event.id, sponsorId, page)}>Try again</Link>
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
              <Link href={leadsHref(event.id, sponsorId)}>Back to the first page</Link>
            </Button>
          }
        />
      ) : list.rows.length === 0 ? (
        <EmptyState
          icon={Contact}
          title="No leads yet"
          description="A lead is someone this sponsor scanned with the badge QR or met in a meeting that an organizer marked as held."
        />
      ) : (
        <div className="space-y-3">
          <LeadsTable rows={list.rows} label={`Leads of ${title}`} />
          <LeadsPagination page={page} total={list.total} hrefFor={(p) => leadsHref(event.id, sponsorId, p)} />
        </div>
      )}
    </div>
  );
}
