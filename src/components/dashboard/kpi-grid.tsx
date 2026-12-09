import { Card, CardContent } from "@/components/ui/card";
import { formatDayLabel, formatPercent, type DashboardFigures } from "@/lib/domain/dashboard";

type KpiGridProps = { figures: DashboardFigures };

type Kpi = { label: string; value: string; hint: string };

function buildKpis(f: DashboardFigures): Kpi[] {
  const scope = f.day ? formatDayLabel(f.day) : "all days";
  return [
    {
      label: "Attendees joined",
      value: String(f.attendeesJoined),
      hint: f.day ? `Joined by the end of ${scope}` : "Joined the event",
    },
    {
      label: "Profiles completed",
      value: String(f.profilesCompleted),
      hint:
        f.profileCompletionRate === null
          ? "No attendees yet"
          : `${formatPercent(f.profileCompletionRate)} of joined attendees`,
    },
    {
      label: "Requests sent",
      value: String(f.requestsSent),
      hint: f.day ? `For meetings on ${scope}` : "Meeting requests, any status",
    },
    {
      label: "Acceptance rate",
      value: formatPercent(f.acceptanceRate),
      hint: f.requestsSent === 0 ? "No requests yet" : `${f.requestsAccepted} of ${f.requestsSent} requests accepted`,
    },
    {
      label: "Meetings booked",
      value: String(f.meetingsBooked),
      hint: "Not cancelled",
    },
    {
      label: "Meetings held",
      value: String(f.meetingsHeld),
      hint: f.meetingsBooked === 0 ? "No meetings yet" : `of ${f.meetingsBooked} booked`,
    },
  ];
}

export function KpiGrid({ figures }: KpiGridProps) {
  return (
    <dl className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-3">
      {buildKpis(figures).map((kpi) => (
        <Card key={kpi.label} className="gap-2 py-5">
          <CardContent className="px-5">
            <dt className="text-sm text-muted-foreground">{kpi.label}</dt>
            <dd className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{kpi.value}</dd>
            <p className="mt-1 text-xs text-muted-foreground">{kpi.hint}</p>
          </CardContent>
        </Card>
      ))}
    </dl>
  );
}
