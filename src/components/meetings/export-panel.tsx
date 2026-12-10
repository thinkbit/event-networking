import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EXPORT_KINDS, EXPORT_LABELS, type ExportKind } from "@/lib/domain/exports";

const DESCRIPTIONS: Record<ExportKind, string> = {
  attendees: "Everyone invited or joined: name, email, company, job title, group, status.",
  meetings: "Every meeting: day, local start and end, location, status and both attendees.",
  feedback: "Ratings and notes attendees left after a meeting.",
};

type ExportPanelProps = { eventId: string; timeZone: string; canExport: boolean };

/**
 * One POST form per CSV (a link would let a prefetch write audit rows). Owners and admins only:
 * the files contain email addresses.
 */
export function ExportPanel({ eventId, timeZone, canExport }: ExportPanelProps) {
  return (
    <section aria-labelledby="export-heading" className="space-y-3 rounded-xl border bg-card p-4">
      <div>
        <h2 id="export-heading" className="text-base font-semibold">
          Export CSV
        </h2>
        <p className="text-sm text-muted-foreground">
          Times are written in the event time zone ({timeZone}). Messages and contact notes are never included. Every
          export is recorded in the audit log.
        </p>
      </div>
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
    </section>
  );
}
