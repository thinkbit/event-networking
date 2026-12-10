import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/forms/form";
import { NativeSelect } from "@/components/ui/native-select";
import { ACTIONS } from "@/config/copy";
import {
  MEETING_STATUSES,
  MEETING_STATUS_LABELS,
  hasActiveFilters,
  meetingsHref,
  type MeetingFilters,
} from "@/lib/domain/meetings";
import { formatDayLabel } from "@/lib/domain/dashboard";
import type { MeetingFilterOptions } from "@/lib/meetings/queries";

type MeetingsFiltersProps = {
  eventId: string;
  days: readonly string[];
  options: MeetingFilterOptions;
  filters: MeetingFilters;
};

/** Plain GET form (works without JavaScript): day, status, location and attendee group. */
export function MeetingsFilters({
  eventId,
  days,
  options,
  filters,
}: MeetingsFiltersProps) {
  return (
    <form
      action="/organize/meetings"
      method="get"
      aria-label="Filter meetings"
      className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
    >
      <input type="hidden" name="event" value={eventId} />
      <Field id="filter-day" label="Day">
        <NativeSelect name="day" defaultValue={filters.day ?? ""}>
          <option value="">All days</option>
          {days.map((day) => (
            <option key={day} value={day}>
              {formatDayLabel(day)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="filter-status" label="Status">
        <NativeSelect name="status" defaultValue={filters.status ?? ""}>
          <option value="">All statuses</option>
          {MEETING_STATUSES.map((status) => (
            <option key={status} value={status}>
              {MEETING_STATUS_LABELS[status]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="filter-location" label="Location">
        <NativeSelect name="location" defaultValue={filters.location ?? ""}>
          <option value="">All locations</option>
          {options.locations.map((location) => (
            <option key={location.id} value={location.id}>
              {location.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="filter-group" label="Attendee group">
        <NativeSelect name="group" defaultValue={filters.group ?? ""}>
          <option value="">All groups</option>
          {options.groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
        <Button type="submit">{ACTIONS.applyFilters}</Button>
        {hasActiveFilters(filters) && (
          <Button asChild variant="outline">
            <Link href={meetingsHref(eventId)}>{ACTIONS.clearFilters}</Link>
          </Button>
        )}
      </div>
    </form>
  );
}
