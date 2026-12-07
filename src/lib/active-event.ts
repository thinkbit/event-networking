/**
 * "Current event" convention shared by all attendee and organizer pages.
 *
 * A user can attend or manage several events. Pages read the chosen event id from the cookie
 * ACTIVE_EVENT_COOKIE (set by the event picker built in NET-02 / NET-01) and validate it with
 * pickActiveEventId() against the events the user can actually see (an RLS-filtered query on
 * networking.events). Never trust the cookie alone: RLS is the real check.
 */

export const ACTIVE_EVENT_COOKIE = "nw_event";

export type EventChoice = { id: string; startsOn: string; status: "draft" | "open" | "closed" };

/**
 * Returns the cookie's event if it is still available; otherwise the open event that starts
 * soonest, then the most recent other event; null when there are none.
 */
export function pickActiveEventId(cookieValue: string | null | undefined, available: readonly EventChoice[]): string | null {
  if (cookieValue && available.some((e) => e.id === cookieValue)) return cookieValue;
  const open = available.filter((e) => e.status === "open").sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  if (open.length > 0) return open[0].id;
  const rest = [...available].sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  return rest[0]?.id ?? null;
}
