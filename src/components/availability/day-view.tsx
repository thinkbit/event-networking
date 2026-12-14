import Link from "next/link";
import { Ban, CalendarClock, CircleCheck, Clock } from "lucide-react";

import { SlotToggle } from "@/components/availability/slot-toggle";
import { Badge } from "@/components/ui/badge";
import { AVAILABILITY_LABELS, canToggleSlot, type AvailabilityDay, type AvailabilitySlot, type SlotAvailability } from "@/lib/domain/availability";
import { cn } from "@/lib/utils";

const STATE_STYLE: Record<SlotAvailability, { icon: typeof Ban; row: string; badge: string }> = {
  open: { icon: CircleCheck, row: "bg-card", badge: "border-success/40 bg-success/10 text-foreground" },
  blocked: { icon: Ban, row: "border-dashed bg-muted/50", badge: "border-border bg-muted text-foreground" },
  busy: { icon: CalendarClock, row: "border-primary/40 bg-accent", badge: "border-transparent bg-primary text-primary-foreground" },
};

/** Day picker: one link per event day, the current one marked for screen readers and by its fill. */
export function DayTabs({ days, current }: { days: AvailabilityDay[]; current: string }) {
  if (days.length < 2) return null;
  return (
    <nav aria-label="Event days">
      <ul className="flex gap-2 overflow-x-auto pb-1">
        {days.map((day) => {
          const active = day.day === current;
          return (
            <li key={day.day} className="shrink-0">
              <Link
                href={`/availability?day=${day.day}`}
                aria-current={active ? "date" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium whitespace-nowrap outline-none transition-colors sm:min-h-9",
                  "focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent",
                )}
              >
                {day.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** "8 open · 2 blocked · 1 meeting" for the shown day. */
export function DaySummary({ day }: { day: AvailabilityDay }) {
  const { open, blocked, busy } = day.counts;
  return (
    <span aria-live="polite">{`${open} open · ${blocked} blocked · ${busy} ${busy === 1 ? "meeting" : "meetings"}`}</span>
  );
}

/**
 * One day of the attendee's slots, each marked Open, Blocked or Meeting (by icon and word, never by
 * colour alone). Open and blocked slots that have not started can be toggled; a slot with a meeting
 * points to the agenda, where the meeting can be cancelled first.
 */
export function DayView({ day }: { day: AvailabilityDay }) {
  return (
    <ul aria-label={`Your time slots on ${day.label}`} className="space-y-2">
      {day.slots.map((slot) => (
        <SlotRow key={slot.id} slot={slot} dayLabel={day.label} />
      ))}
    </ul>
  );
}

function SlotRow({ slot, dayLabel }: { slot: AvailabilitySlot; dayLabel: string }) {
  const style = STATE_STYLE[slot.state];
  const Icon = slot.past ? Clock : style.icon;
  const label = `${dayLabel}, ${slot.label}`;

  return (
    <li
      data-state={slot.state}
      className={cn(
        "flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between",
        style.row,
        slot.past && "opacity-70",
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Icon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 space-y-1">
          <p className="font-medium tabular-nums">{slot.label}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={style.badge}>{AVAILABILITY_LABELS[slot.state]}</Badge>
            {slot.past && <span className="text-xs text-muted-foreground">Over</span>}
          </div>
          {slot.state === "busy" && !slot.past && (
            <p className="text-xs text-muted-foreground">
              You have a meeting then. To block this time,{" "}
              <Link href="/agenda" className="font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                cancel the meeting in your agenda
              </Link>{" "}
              first.
            </p>
          )}
        </div>
      </div>
      {canToggleSlot(slot) && <SlotToggle slotId={slot.id} label={label} blocked={slot.state === "blocked"} />}
    </li>
  );
}
