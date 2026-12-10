import Link from "next/link";

import { Button } from "@/components/ui/button";
import { dashboardHref } from "@/lib/dashboard/input";
import { formatDayLabel } from "@/lib/domain/dashboard";

type DayFilterProps = {
  eventId: string;
  days: readonly string[];
  /** null = all days. */
  selectedDay: string | null;
};

/** "All days" or one event day. Server-rendered links, so the figures come from the server. */
export function DayFilter({ eventId, days, selectedDay }: DayFilterProps) {
  const options: Array<{ day: string | null; label: string }> = [
    { day: null, label: "All days" },
    ...days.map((day) => ({ day, label: formatDayLabel(day) })),
  ];
  return (
    <nav aria-label="Show figures for" className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = option.day === selectedDay;
        return (
          <Button key={option.day ?? "all"} asChild size="sm" variant={active ? "default" : "outline"}>
            <Link href={dashboardHref(eventId, option.day)} aria-current={active ? "page" : undefined}>
              {option.label}
            </Link>
          </Button>
        );
      })}
    </nav>
  );
}
