import Link from "next/link";

import { ScrollRegion } from "@/components/scroll-region";
import { Button } from "@/components/ui/button";
import { leadsHref, sponsorLabel, type SponsorSummary } from "@/lib/domain/leads";
import { formatCount } from "@/lib/domain/numbers";

type SponsorTableProps = { eventId: string; sponsors: readonly SponsorSummary[] };

/** Every sponsor and exhibitor of the event with how many people they scanned or met. */
export function SponsorTable({ eventId, sponsors }: SponsorTableProps) {
  return (
    <ScrollRegion label="Sponsors and exhibitors of this event, with their lead counts">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="sr-only">Sponsors and exhibitors of this event, with their lead counts</caption>
        <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">Sponsor or exhibitor</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Leads</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Scanned</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Met</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Shared notes</th>
            <th scope="col" className="px-4 py-3 font-medium">Report</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {sponsors.map((sponsor) => (
            <tr key={sponsor.id} className="align-top">
              <th scope="row" className="px-4 py-3 text-left font-normal">
                <p className="font-medium">{sponsorLabel(sponsor)}</p>
                <p className="text-xs text-muted-foreground">
                  {sponsor.company?.trim() ? `${sponsor.name} · ` : ""}
                  {sponsor.groupName}
                </p>
              </th>
              <td className="px-4 py-3 text-right tabular-nums">{formatCount(sponsor.leads)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{formatCount(sponsor.scanned)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{formatCount(sponsor.met)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{formatCount(sponsor.sharedNotes)}</td>
              <td className="px-4 py-3">
                <Button asChild size="sm" variant="outline">
                  <Link href={leadsHref(eventId, sponsor.id)}>
                    Open report<span className="sr-only"> for {sponsorLabel(sponsor)}</span>
                  </Link>
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
