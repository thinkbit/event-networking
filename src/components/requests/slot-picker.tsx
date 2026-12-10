"use client";

import type { SlotDay } from "@/lib/domain/meeting-requests";
import { cn } from "@/lib/utils";

/** Free slots as one-tap radio buttons grouped by day. Controlled: the form owns the chosen slot id. */
export function SlotPicker({
  days,
  value,
  onChange,
  legend,
}: {
  days: SlotDay[];
  value: string;
  onChange: (slotId: string) => void;
  legend: string;
}) {
  return (
    <fieldset className="space-y-4">
      <legend className="text-sm font-medium">{legend}</legend>
      {days.map((day) => (
        <div key={day.day} className="space-y-2">
          <h3 className="text-sm text-muted-foreground">{day.label}</h3>
          <div className="flex flex-wrap gap-2">
            {day.slots.map((slot) => (
              <label
                key={slot.id}
                className={cn(
                  "cursor-pointer rounded-md border px-3 py-2 text-sm tabular-nums transition-colors hover:bg-accent",
                  "has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground",
                  "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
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
                {slot.label}
              </label>
            ))}
          </div>
        </div>
      ))}
    </fieldset>
  );
}
