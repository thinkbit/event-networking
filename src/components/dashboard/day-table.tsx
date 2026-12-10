import { ScrollRegion } from "@/components/scroll-region";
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
  return (
    <ScrollRegion label="Dashboard figures by event day">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="sr-only">Dashboard figures by event day</caption>
        <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">Day</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Attendees joined</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Profiles completed</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Requests sent</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Acceptance rate</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Meetings booked</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">Meetings held</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row) => {
            const selected = row.day === selectedDay;
            return (
              <tr
                key={row.day ?? "all"}
                aria-current={selected ? "true" : undefined}
                className={cn("tabular-nums", selected && "bg-accent", row.day === null && "font-medium")}
              >
                <th scope="row" className="px-4 py-3 text-left font-medium">
                  {row.day ? formatDayLabel(row.day) : "All days"}
                </th>
                <td className="px-4 py-3 text-right">{formatCount(row.attendeesJoined)}</td>
                <td className="px-4 py-3 text-right">{formatCount(row.profilesCompleted)}</td>
                <td className="px-4 py-3 text-right">{formatCount(row.requestsSent)}</td>
                <td className="px-4 py-3 text-right">{formatPercent(row.acceptanceRate)}</td>
                <td className="px-4 py-3 text-right">{formatCount(row.meetingsBooked)}</td>
                <td className="px-4 py-3 text-right">{formatCount(row.meetingsHeld)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
