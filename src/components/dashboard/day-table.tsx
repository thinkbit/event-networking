import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { formatDayLabel, formatPercent, type DashboardFigures } from "@/lib/domain/dashboard";
import { formatCount } from "@/lib/domain/numbers";

type DayTableProps = {
  total: DashboardFigures;
  days: readonly DashboardFigures[];
  /** null = all days. */
  selectedDay: string | null;
};

/** The same figures for every event day, side by side. */
export function DayTable({ total, days, selectedDay }: DayTableProps) {
  const rows = [...days, total];
  const num = "text-right";
  return (
    <Table label="Dashboard figures by event day" minWidth={640}>
      <TableHeader>
        <TableRow>
          <TableHead>Day</TableHead>
          <TableHead className={num}>Attendees joined</TableHead>
          <TableHead className={num}>Profiles completed</TableHead>
          <TableHead className={num}>Requests sent</TableHead>
          <TableHead className={num}>Acceptance rate</TableHead>
          <TableHead className={num}>Meetings booked</TableHead>
          <TableHead className={num}>Meetings held</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const selected = row.day === selectedDay;
          return (
            <TableRow
              key={row.day ?? "all"}
              aria-current={selected ? "true" : undefined}
              className={cn("tabular-nums", selected && "bg-accent", row.day === null && "font-medium")}
            >
              <TableHead scope="row" className="text-left">
                {row.day ? formatDayLabel(row.day) : "All days"}
              </TableHead>
              <TableCell className={num}>{formatCount(row.attendeesJoined)}</TableCell>
              <TableCell className={num}>{formatCount(row.profilesCompleted)}</TableCell>
              <TableCell className={num}>{formatCount(row.requestsSent)}</TableCell>
              <TableCell className={num}>{formatPercent(row.acceptanceRate)}</TableCell>
              <TableCell className={num}>{formatCount(row.meetingsBooked)}</TableCell>
              <TableCell className={num}>{formatCount(row.meetingsHeld)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
