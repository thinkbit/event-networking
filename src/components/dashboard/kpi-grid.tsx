import { Card } from "@/components/ui/card";
import { formatDayLabel, formatPercent, type DashboardFigures } from "@/lib/domain/dashboard";
import { formatCount } from "@/lib/domain/numbers";

type KpiGridProps = { figures: DashboardFigures };

type Kpi = { label: string; value: string; hint: string };

function buildKpis(f: DashboardFigures): Kpi[] {
  const scope = f.day ? formatDayLabel(f.day) : "all days";
  return [
    {
      label: "Attendees joined",
      value: formatCount(f.attendeesJoined),
      hint: f.day ? `Joined by the end of ${scope}` : "Joined the event",
    },
    {
      label: "Profiles completed",
      value: formatCount(f.profilesCompleted),
      hint:
        f.profileCompletionRate === null
          ? "No attendees yet"
          : `${formatPercent(f.profileCompletionRate)} of joined attendees`,
    },
    {
      label: "Requests sent",
      value: formatCount(f.requestsSent),
      hint: f.day ? `For meetings on ${scope}` : "Meeting requests, any status",
    },
    {
      label: "Acceptance rate",
      value: formatPercent(f.acceptanceRate),
      hint:
        f.requestsSent === 0
          ? "No requests yet"
          : `${formatCount(f.requestsAccepted)} of ${formatCount(f.requestsSent)} requests accepted`,
    },
    {
      label: "Meetings booked",
      value: formatCount(f.meetingsBooked),
      hint: "Not cancelled",
    },
    {
      label: "Meetings held",
      value: formatCount(f.meetingsHeld),
      hint: f.meetingsBooked === 0 ? "No meetings yet" : `of ${formatCount(f.meetingsBooked)} booked`,
    },
  ];
}

/**
 * The six figures. One column on a phone (they stack), two from 420 px, three on a wide screen.
 * A description list: every card is a <div> holding the term (label), the value and a hint, which is
 * the structure screen readers expect ("Attendees joined: 10, Joined the event").
 */
export function KpiGrid({ figures }: KpiGridProps) {
  return (
    <dl className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-3">
      {buildKpis(figures).map((kpi) => (
        <Card key={kpi.label} className="gap-1 px-5 py-5">
          <dt className="text-sm text-muted-foreground">{kpi.label}</dt>
          <dd className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{kpi.value}</dd>
          <dd className="mt-1 text-xs text-muted-foreground">{kpi.hint}</dd>
        </Card>
      ))}
    </dl>
  );
}
