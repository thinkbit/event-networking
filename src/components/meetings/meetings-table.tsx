import { PersonAvatar } from "@/components/brand/person-avatar";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDayLabel } from "@/lib/domain/dashboard";
import { BOOKED_BY_ORGANIZER } from "@/lib/domain/organizer-booking";
import {
  MEETING_STATUS_LABELS,
  meetingTimeLabel,
  type MeetingParty,
  type MeetingRow,
} from "@/lib/domain/meetings";
import type { MeetingStatus } from "@/lib/supabase/types";
import { OutcomeButtons } from "./outcome-buttons";

/** Status tones (UI.md "Brand"): blue waiting, green done, danger no-show, grey cancelled. */
const STATUS_VARIANT: Record<MeetingStatus, "blue" | "green" | "danger" | "neutral"> = {
  scheduled: "blue",
  held: "green",
  no_show: "danger",
  cancelled: "neutral",
};

function Party({ party }: { party: MeetingParty }) {
  const detail = [party.company, party.group].filter(Boolean).join(" · ");
  return (
    <div className="flex items-center gap-2.5">
      <PersonAvatar seed={party.id} className="size-8" />
      <div>
        <p className="font-semibold">{party.name}</p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
    </div>
  );
}

type MeetingsTableProps = { rows: readonly MeetingRow[]; timeZone: string };

export function MeetingsTable({ rows, timeZone }: MeetingsTableProps) {
  return (
    <Table label={`Meetings of this event, times in ${timeZone}`} minWidth={760}>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Location</TableHead>
          <TableHead>Attendees</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Outcome</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id} className="align-top">
            <TableCell>
              <p className="font-medium tabular-nums">{meetingTimeLabel(row, timeZone)}</p>
              <p className="text-xs text-muted-foreground">{formatDayLabel(row.day)}</p>
            </TableCell>
            <TableCell>{row.locationName}</TableCell>
            <TableCell>
              <div className="grid gap-2 sm:grid-cols-2">
                <Party party={row.a} />
                <Party party={row.b} />
              </div>
            </TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1.5">
                <Badge variant={STATUS_VARIANT[row.status]}>{MEETING_STATUS_LABELS[row.status]}</Badge>
                {row.bookedByOrganizer && <Badge variant="violet">{BOOKED_BY_ORGANIZER}</Badge>}
              </div>
            </TableCell>
            <TableCell>
              <OutcomeButtons meetingId={row.id} status={row.status} who={`${row.a.name} and ${row.b.name}`} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
