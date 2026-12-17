import { FilterNav } from "@/components/filter-nav";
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
    <FilterNav
      label="Show figures for"
      items={options.map((option) => ({
        key: option.day ?? "all",
        label: option.label,
        href: dashboardHref(eventId, option.day),
        active: option.day === selectedDay,
      }))}
    />
  );
}
