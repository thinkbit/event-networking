import { Badge } from "@/components/ui/badge";
import { formatDayLabel } from "@/lib/domain/dashboard";
import {
  MEETING_STATUS_LABELS,
  meetingTimeLabel,
  type MeetingParty,
  type MeetingRow,
} from "@/lib/domain/meetings";
import type { MeetingStatus } from "@/lib/supabase/types";
import { OutcomeButtons } from "./outcome-buttons";

const STATUS_VARIANT: Record<MeetingStatus, "default" | "secondary" | "outline" | "destructive"> = {
  scheduled: "outline",
  held: "default",
  no_show: "destructive",
  cancelled: "secondary",
};

function Party({ party }: { party: MeetingParty }) {
  const detail = [party.company, party.group].filter(Boolean).join(" · ");
  return (
    <div>
      <p className="font-medium">{party.name}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

type MeetingsTableProps = { rows: readonly MeetingRow[]; timeZone: string };

export function MeetingsTable({ rows, timeZone }: MeetingsTableProps) {
  return (
    // `relative` makes this box the containing block of the row status messages (sr-only = absolute).
    // Without it they sit at the far right of the 760px table, escape the scroll clip and widen the
    // whole page on a phone.
    <div className="relative overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[760px] text-sm">
        <caption className="sr-only">Meetings of this event, times in {timeZone}</caption>
        <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">When</th>
            <th scope="col" className="px-4 py-3 font-medium">Location</th>
            <th scope="col" className="px-4 py-3 font-medium">Attendees</th>
            <th scope="col" className="px-4 py-3 font-medium">Status</th>
            <th scope="col" className="px-4 py-3 font-medium">Mark as</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row) => (
            <tr key={row.id} className="align-top">
              <td className="px-4 py-3">
                <p className="font-medium tabular-nums">{meetingTimeLabel(row, timeZone)}</p>
                <p className="text-xs text-muted-foreground">{formatDayLabel(row.day)}</p>
              </td>
              <td className="px-4 py-3">{row.locationName}</td>
              <td className="px-4 py-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Party party={row.a} />
                  <Party party={row.b} />
                </div>
              </td>
              <td className="px-4 py-3">
                <Badge variant={STATUS_VARIANT[row.status]}>{MEETING_STATUS_LABELS[row.status]}</Badge>
              </td>
              <td className="px-4 py-3">
                <OutcomeButtons meetingId={row.id} status={row.status} who={`${row.a.name} and ${row.b.name}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
