import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";

type LeadExportFormProps = {
  /** Where the POST goes: /organize/leads/export (organizers) or /leads/export (a sponsor's own list). */
  action: string;
  eventId: string;
  /** Organizers name the sponsor; a sponsor's own export sends no sponsor id at all. */
  sponsorId?: string;
  /** Names the download for screen readers ("Download the leads of Sample Cloud Sponsor as CSV"). */
  label: string;
  describedBy: string;
};

/** One POST form (a link would let a prefetch write an audit row). */
export function LeadExportForm({ action, eventId, sponsorId, label, describedBy }: LeadExportFormProps) {
  return (
    <form action={action} method="post">
      <input type="hidden" name="event" value={eventId} />
      {sponsorId && <input type="hidden" name="sponsor" value={sponsorId} />}
      <Button type="submit" variant="outline" aria-label={label} aria-describedby={describedBy}>
        <Download aria-hidden="true" />
        Download CSV
      </Button>
    </form>
  );
}
