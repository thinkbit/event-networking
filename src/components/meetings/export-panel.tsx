import { Download } from "lucide-react";

import { Section } from "@/components/page/section";
import { Button } from "@/components/ui/button";
import { EXPORT_KINDS, EXPORT_LABELS, type ExportKind } from "@/lib/domain/exports";

const DESCRIPTIONS: Record<ExportKind, string> = {
  attendees: "Everyone invited or joined: name, email, company, job title, group, status.",
  meetings: "Every meeting: day, local start and end, location, status and both attendees.",
  feedback: "Meeting feedback as totals per day: meetings held, no-show and ratings given. No names or notes.",
};

type ExportPanelProps = { eventId: string; timeZone: string; canExport: boolean };

/**
 * One POST form per CSV (a link would let a prefetch write audit rows). Owners and admins only:
 * the files contain email addresses.
 */
export function ExportPanel({ eventId, timeZone, canExport }: ExportPanelProps) {
  return (
    <Section
      id="export-heading"
      title="Export CSV"
      description={`Times are written in the event time zone (${timeZone}). Messages and contact notes are never included. Every export is recorded in the audit log.`}
      contentClassName="space-y-3"
    >
      {canExport ? (
        <ul className="grid gap-3 md:grid-cols-3">
          {EXPORT_KINDS.map((kind) => (
            <li key={kind} className="flex flex-col justify-between gap-3 rounded-lg border p-3">
              <div>
                <h3 className="font-medium">{EXPORT_LABELS[kind]} file</h3>
                <p id={`export-${kind}-help`} className="text-xs text-muted-foreground">
                  {DESCRIPTIONS[kind]}
                </p>
              </div>
              <form action={`/organize/meetings/export/${kind}`} method="post">
                <input type="hidden" name="event" value={eventId} />
                <Button type="submit" variant="outline" size="sm" aria-describedby={`export-${kind}-help`}>
                  <Download aria-hidden="true" />
                  Download {EXPORT_LABELS[kind].toLowerCase()} CSV
                </Button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          Exports contain attendee email addresses, so only owners and admins of the organization can download them.
        </p>
      )}
    </Section>
  );
}
