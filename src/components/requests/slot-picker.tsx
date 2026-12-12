"use client";

import { Check } from "lucide-react";

import type { SlotDay } from "@/lib/domain/meeting-requests";
import { cn } from "@/lib/utils";

/**
 * Free slots as one-tap radio buttons grouped by day. Controlled: the form owns the chosen slot id.
 *
 * - Native radio buttons in a labelled `radiogroup`: Tab reaches it, the arrow keys move between
 *   times, Space picks one. (A div rather than a fieldset: Chrome does not let a fieldset shrink
 *   as a flex item, which the dialog layout needs.)
 * - The times scroll inside their own box (NET-06-4), so a long day never pushes the message and
 *   the send button off a phone screen; each day's name stays on top while its times scroll. On a
 *   page the box is at most 40% of the screen tall; in the request dialog (`fill`) it takes the
 *   height the dialog has left, never less than two rows.
 * - Each time is at least 44 px tall on a phone; the chosen one is filled and carries a tick, so
 *   the choice does not rely on colour alone.
 */
export function SlotPicker({
  days,
  value,
  onChange,
  legend,
  fill = false,
}: {
  days: SlotDay[];
  value: string;
  onChange: (slotId: string) => void;
  legend: string;
  /** Grow to the height the parent (a flex column) has left, instead of the 40% cap. */
  fill?: boolean;
}) {
  const count = days.reduce((sum, day) => sum + day.slots.length, 0);

  return (
    <div
      role="radiogroup"
      aria-labelledby="slot-picker-label"
      aria-describedby="slot-picker-hint"
      aria-required="true"
      className={cn("min-w-0", fill && "flex min-h-0 flex-1 flex-col")}
    >
      <p id="slot-picker-label" className="shrink-0 text-sm font-medium">
        {legend}
      </p>
      <p id="slot-picker-hint" className="mt-1 mb-2 shrink-0 text-xs text-muted-foreground">
        {count === 1 ? "1 free time" : `${count} free times`}, shown in the event&apos;s time zone.
      </p>
      <div
        data-slot="slot-picker-scroll"
        className={cn(
          "overflow-y-auto overscroll-contain rounded-md border bg-card",
          fill ? "min-h-28 flex-1" : "max-h-[min(40dvh,20rem)]",
        )}
      >
        {days.map((day) => (
          <div key={day.day} role="group" aria-labelledby={`slot-day-${day.day}`}>
            <h3 id={`slot-day-${day.day}`} className="sticky top-0 z-10 border-b bg-card px-3 py-2 text-sm font-semibold">
              {day.label}
            </h3>
            <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
              {day.slots.map((slot) => (
                <label
                  key={slot.id}
                  className={cn(
                    "group relative flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-md border bg-background px-2 text-sm font-medium whitespace-nowrap tabular-nums transition-colors hover:bg-accent sm:min-h-9",
                    "has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground",
                    "has-[:focus-visible]:border-ring has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                  )}
                >
                  <input
                    type="radio"
                    name="slotId"
                    value={slot.id}
                    checked={value === slot.id}
                    onChange={() => onChange(slot.id)}
                    className="sr-only"
                    required
                  />
                  <Check aria-hidden="true" className="hidden size-4 shrink-0 group-has-[:checked]:block" />
                  {slot.label}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
