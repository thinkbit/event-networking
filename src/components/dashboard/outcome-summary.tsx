import { CalendarX, CheckCheck, CircleHelp, Clock, ThumbsUp, type LucideIcon } from "lucide-react";

import { IconChip, type Tone } from "@/components/brand/icon-chip";
import { Card } from "@/components/ui/card";
import { formatPercentValue, formatCount } from "@/lib/domain/numbers";
import { MIN_RATINGS_FOR_SPLIT, usefulPercent, type OutcomeSummary } from "@/lib/domain/meeting-feedback";

type Kpi = { label: string; value: string; hint: string; icon: LucideIcon; tone: Tone };

function buildKpis(s: OutcomeSummary): Kpi[] {
  const split = usefulPercent(s);
  return [
    { icon: Clock, tone: "neutral", label: "Meetings ended", value: formatCount(s.ended), hint: "Not cancelled, time slot over" },
    { icon: CheckCheck, tone: "green", label: "Held", value: formatCount(s.held), hint: "Marked held by an organizer or an attendee" },
    { icon: CalendarX, tone: "danger", label: "No-show", value: formatCount(s.noShow), hint: "Marked as not happened" },
    { icon: CircleHelp, tone: "blue", label: "Not marked yet", value: formatCount(s.unmarked), hint: "Ended and still scheduled" },
    {
      icon: ThumbsUp,
      tone: "violet",
      label: "Rated useful",
      value: formatPercentValue(split),
      hint:
        s.useful === null
          ? s.ratings === 0
            ? "No ratings yet"
            : `${formatCount(s.ratings)} ${s.ratings === 1 ? "rating" : "ratings"} so far. The split shows from ${MIN_RATINGS_FOR_SPLIT} ratings, so no one's answer can be picked out.`
          : `${formatCount(s.useful)} of ${formatCount(s.ratings)} ratings`,
    },
  ];
}

/**
 * Meeting outcomes and feedback totals for one event (NET-07-5). Counts only: attendees' ratings and
 * notes are private to them, so organizers never see who rated what, or any note. A description list
 * like the other figures: term, value and hint per card.
 */
export function OutcomeSummaryView({ summary }: { summary: OutcomeSummary }) {
  return (
    <>
      <dl className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-3">
        {buildKpis(summary).map((kpi) => (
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
      <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
        <li>
          Either attendee can say whether a meeting happened once its slot is over: held if anyone says it did. Your mark in{" "}
          <span className="font-medium">Meetings &amp; exports</span> always stands.
        </li>
        <li>Feedback is private to each attendee. You see totals only: never who rated, or what they wrote.</li>
      </ul>
    </>
  );
}
