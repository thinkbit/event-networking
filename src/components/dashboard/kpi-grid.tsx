import { CalendarCheck, CheckCheck, Handshake, Send, UserCheck, Users, type LucideIcon } from "lucide-react";

import { IconChip, type Tone } from "@/components/brand/icon-chip";
import { Card } from "@/components/ui/card";
import { formatDayLabel, formatPercent, type DashboardFigures } from "@/lib/domain/dashboard";
import { formatCount } from "@/lib/domain/numbers";

type KpiGridProps = { figures: DashboardFigures };

type Kpi = { label: string; value: string; hint: string; icon: LucideIcon; tone: Tone };

function buildKpis(f: DashboardFigures): Kpi[] {
  const scope = f.day ? formatDayLabel(f.day) : "all days";
  return [
    {
      label: "Attendees joined",
      icon: Users,
      tone: "violet",
      value: formatCount(f.attendeesJoined),
      hint: f.day ? `Joined by the end of ${scope}` : "Joined the event",
    },
    {
      label: "Profiles completed",
      icon: UserCheck,
      tone: "violet",
      value: formatCount(f.profilesCompleted),
      hint:
        f.profileCompletionRate === null
          ? "No attendees yet"
          : `${formatPercent(f.profileCompletionRate)} of joined attendees`,
    },
    {
      label: "Requests sent",
      icon: Send,
      tone: "blue",
      value: formatCount(f.requestsSent),
      hint: f.day ? `For meetings on ${scope}` : "Meeting requests, any status",
    },
    {
      label: "Acceptance rate",
      icon: CheckCheck,
      tone: "green",
      value: formatPercent(f.acceptanceRate),
      hint:
        f.requestsSent === 0
          ? "No requests yet"
          : `${formatCount(f.requestsAccepted)} of ${formatCount(f.requestsSent)} requests accepted`,
    },
    {
      label: "Meetings booked",
      icon: CalendarCheck,
      tone: "blue",
      value: formatCount(f.meetingsBooked),
      hint: "Not cancelled",
    },
    {
      label: "Meetings held",
      icon: Handshake,
      tone: "green",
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
          <dt className="flex items-center gap-2.5 text-sm font-semibold text-muted-foreground">
            <IconChip icon={kpi.icon} tone={kpi.tone} size="sm" />
            {kpi.label}
          </dt>
          <dd className="mt-2 text-3xl font-bold tracking-tight tabular-nums">{kpi.value}</dd>
          <dd className="mt-1 text-xs text-muted-foreground">{kpi.hint}</dd>
        </Card>
      ))}
    </dl>
  );
}
