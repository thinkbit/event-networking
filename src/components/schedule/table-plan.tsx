import Link from "next/link";

import { Table, TableBody, TableCell, TableHead, TableHeader } from "@/components/ui/table";
import { formatDayLabel } from "@/lib/domain/schedule";
import {
  formatPlanPerson,
  PLAN_STATUS_LABELS,
  tablePlanHref,
  type PlanRow,
} from "@/lib/domain/table-plan";
import { cn } from "@/lib/utils";

/** Links to each event day's plan. Hidden for a one-day event and when printing. */
export function PlanDayLinks({
  eventId,
  days,
  current,
  free,
}: {
  eventId: string;
  days: string[];
  current: string;
  free: "show" | "hide";
}) {
  if (days.length < 2) return null;
  return (
    <nav aria-label="Event days" className="print:hidden">
      <ul className="flex gap-2 overflow-x-auto pb-1">
        {days.map((day) => {
          const active = day === current;
          return (
            <li key={day} className="shrink-0">
              <Link
                href={tablePlanHref(eventId, day, free)}
                aria-current={active ? "date" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium whitespace-nowrap outline-none transition-colors sm:min-h-9",
                  "focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent",
                )}
              >
                {formatDayLabel(day)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * The plan of one day: one row per location in each slot. Fixed column widths and wrapping text keep
 * every column on an A4 page; a slot's rows stay together on one printed page where they fit, and the
 * header row repeats on every page. Shows names and companies only, never emails.
 */
export function TablePlanTable({ rows, caption }: { rows: PlanRow[]; caption: string }) {
  const cell = "px-3 py-2 align-top print:px-1.5 print:py-1";
  return (
    <Table label={caption} minWidth={576} className="table-fixed border-collapse print:min-w-0! print:text-[9pt]">
      <colgroup>
        <col className="w-[16%]" />
        <col className="w-[20%]" />
        <col className="w-[32%]" />
        <col className="w-[32%]" />
      </colgroup>
      <TableHeader className="print:bg-transparent print:text-foreground">
        <tr>
          <TableHead className={cell}>Time</TableHead>
          <TableHead className={cell}>Location</TableHead>
          <TableHead className={cell}>Attendee</TableHead>
          <TableHead className={cell}>Attendee</TableHead>
        </tr>
      </TableHeader>
      {rows.map((row) => (
        <TableBody key={row.slot.id} className="break-inside-avoid divide-y-0 border-b last:border-b-0">
          {row.entries.length === 0 ? (
            <tr>
              <th scope="row" className={cn(cell, "text-left font-medium tabular-nums")}>
                {row.label}
              </th>
              <TableCell colSpan={3} className={cn(cell, "text-muted-foreground")}>
                No meetings
              </TableCell>
            </tr>
          ) : (
            row.entries.map((entry, index) => (
              <tr key={entry.location.id} className={cn(index > 0 && "border-t border-dashed")}>
                {index === 0 && (
                  <th
                    scope="rowgroup"
                    rowSpan={row.entries.length}
                    className={cn(cell, "text-left font-medium tabular-nums")}
                  >
                    {row.label}
                  </th>
                )}
                <TableCell className={cn(cell, "break-words")}>
                  <span className="font-medium">{entry.location.name}</span>
                  {entry.location.reservedGroupName && (
                    <span className="block text-xs text-muted-foreground">
                      Reserved for {entry.location.reservedGroupName}
                    </span>
                  )}
                  {!entry.location.active && <span className="block text-xs text-muted-foreground">Inactive</span>}
                </TableCell>
                {entry.meeting ? (
                  <>
                    <TableCell className={cn(cell, "break-words")}>
                      {formatPlanPerson(entry.meeting.people[0])}
                      {entry.meeting.status !== "scheduled" && (
                        <span className="block text-xs text-muted-foreground">
                          {PLAN_STATUS_LABELS[entry.meeting.status]}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className={cn(cell, "break-words")}>
                      {formatPlanPerson(entry.meeting.people[1])}
                    </TableCell>
                  </>
                ) : (
                  <TableCell colSpan={2} className={cn(cell, "text-muted-foreground")}>
                    Free
                  </TableCell>
                )}
              </tr>
            ))
          )}
        </TableBody>
      ))}
    </Table>
  );
}
