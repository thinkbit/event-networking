import { BarChart3 } from "lucide-react";

import { IconChip } from "@/components/brand/icon-chip";
import { formatDayLabel, formatPercent, percentOf, type DashboardFigures } from "@/lib/domain/dashboard";
import { formatCount } from "@/lib/domain/numbers";

type DayChartProps = { days: readonly DashboardFigures[] };

function Bar({ label, value, max, filled }: { label: string; value: number; max: number; filled: boolean }) {
  // A bar with a value is never invisible: at least 2 % wide.
  const width = value <= 0 ? 0 : Math.max(2, Math.round((value / max) * 100));
  return (
    <div className="flex items-center gap-3">
      <span className="w-14 shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="h-3 flex-1 rounded-full bg-muted" aria-hidden="true">
        <div
          className={filled ? "h-full rounded-full bg-brand" : "h-full rounded-full border-2 border-chart-4 bg-background"}
          style={{ width: `${width}%` }}
        />
      </div>
      <span className="w-12 shrink-0 text-right text-sm font-medium tabular-nums">{formatCount(value)}</span>
    </div>
  );
}

/**
 * Meetings booked and held per event day (NET-08-4). Built so it never depends on colour or on seeing
 * the bars: every bar has its text label and number beside it, "booked" is an outlined bar and
 * "held" a solid one (different shape, not only different colour), the bars are hidden from screen
 * readers because the text says the same, and the "By day" table next to it lists the same figures.
 */
export function DayChart({ days }: DayChartProps) {
  const max = Math.max(1, ...days.map((day) => day.meetingsBooked));
  const anyMeeting = days.some((day) => day.meetingsBooked > 0);

  return (
    <figure aria-labelledby="day-chart-title" className="space-y-4 rounded-xl border bg-card p-5">
      <figcaption>
        <h3 id="day-chart-title" className="flex items-center gap-2.5 text-base font-bold">
          <IconChip icon={BarChart3} tone="blue" size="sm" />
          Meetings by day
        </h3>
        <p className="text-sm text-muted-foreground">
          Outlined bar: meetings booked (not cancelled). Solid bar: meetings held. The table below has the same
          figures.
        </p>
      </figcaption>
      {anyMeeting ? (
        <ul className="space-y-4">
          {days.map((day) => (
            <li key={day.day ?? "all"} className="space-y-1.5">
              <p className="text-sm font-medium">
                {day.day ? formatDayLabel(day.day) : "All days"}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {day.meetingsBooked === 0
                    ? "No meetings"
                    : `${formatPercent(percentOf(day.meetingsHeld, day.meetingsBooked))} held`}
                </span>
              </p>
              <Bar label="Booked" value={day.meetingsBooked} max={max} filled={false} />
              <Bar label="Held" value={day.meetingsHeld} max={max} filled />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No meetings are booked yet, so there is nothing to chart.</p>
      )}
    </figure>
  );
}
