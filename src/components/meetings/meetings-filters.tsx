import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  MEETING_STATUSES,
  MEETING_STATUS_LABELS,
  hasActiveFilters,
  meetingsHref,
  type MeetingFilters,
} from "@/lib/domain/meetings";
import { formatDayLabel } from "@/lib/domain/dashboard";
import type { MeetingFilterOptions } from "@/lib/meetings/queries";

const SELECT_CLASS =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

type MeetingsFiltersProps = {
  eventId: string;
  days: readonly string[];
  options: MeetingFilterOptions;
  filters: MeetingFilters;
};

/** Plain GET form (works without JavaScript): day, status, location and attendee group. */
export function MeetingsFilters({ eventId, days, options, filters }: MeetingsFiltersProps) {
  return (
    <form
      action="/organize/meetings"
      method="get"
      aria-label="Filter meetings"
      className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
    >
      <input type="hidden" name="event" value={eventId} />
      <div className="grid gap-1.5">
        <Label htmlFor="filter-day">Day</Label>
        <select id="filter-day" name="day" defaultValue={filters.day ?? ""} className={SELECT_CLASS}>
          <option value="">All days</option>
          {days.map((day) => (
            <option key={day} value={day}>
              {formatDayLabel(day)}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="filter-status">Status</Label>
        <select id="filter-status" name="status" defaultValue={filters.status ?? ""} className={SELECT_CLASS}>
          <option value="">All statuses</option>
          {MEETING_STATUSES.map((status) => (
            <option key={status} value={status}>
              {MEETING_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="filter-location">Location</Label>
        <select id="filter-location" name="location" defaultValue={filters.location ?? ""} className={SELECT_CLASS}>
          <option value="">All locations</option>
          {options.locations.map((location) => (
            <option key={location.id} value={location.id}>
              {location.name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="filter-group">Attendee group</Label>
        <select id="filter-group" name="group" defaultValue={filters.group ?? ""} className={SELECT_CLASS}>
          <option value="">All groups</option>
          {options.groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
        <Button type="submit">Apply filters</Button>
        {hasActiveFilters(filters) && (
          <Button asChild variant="outline">
            <Link href={meetingsHref(eventId)}>Clear</Link>
          </Button>
        )}
      </div>
    </form>
  );
}
