import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { leadsHref, sponsorLabel, type SponsorSummary } from "@/lib/domain/leads";
import { formatCount } from "@/lib/domain/numbers";

type SponsorTableProps = { eventId: string; sponsors: readonly SponsorSummary[] };

/** Every sponsor and exhibitor of the event with how many people they scanned or met. */
export function SponsorTable({ eventId, sponsors }: SponsorTableProps) {
  return (
    <Table label="Sponsors and exhibitors of this event, with their lead counts">
      <TableHeader>
        <TableRow>
          <TableHead>Sponsor or exhibitor</TableHead>
          <TableHead className="text-right">Leads</TableHead>
          <TableHead className="text-right">Scanned</TableHead>
          <TableHead className="text-right">Met</TableHead>
          <TableHead className="text-right">Shared notes</TableHead>
          <TableHead>Report</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sponsors.map((sponsor) => (
          <TableRow key={sponsor.id} className="align-top">
            <TableCell>
              <p className="font-medium">{sponsorLabel(sponsor)}</p>
              <p className="text-xs text-muted-foreground">
                {sponsor.company?.trim() ? `${sponsor.name} · ` : ""}
                {sponsor.groupName}
              </p>
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatCount(sponsor.leads)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatCount(sponsor.scanned)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatCount(sponsor.met)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatCount(sponsor.sharedNotes)}</TableCell>
            <TableCell>
              <Button asChild size="sm" variant="outline">
                <Link href={leadsHref(eventId, sponsor.id)}>
                  Open report<span className="sr-only"> for {sponsorLabel(sponsor)}</span>
                </Link>
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
