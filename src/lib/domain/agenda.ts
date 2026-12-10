/**
 * The attendee's personal agenda (NET-06-2): scheduled meetings by day with time, table and the
 * other person. Pure functions, no I/O. The database decides who may cancel or move a meeting.
 */
import type { MeetingStatus } from "@/lib/supabase/types";
import { formatDayLabel } from "./meeting-requests";
import { DEFAULT_TIME_ZONE, formatSlotLabel, localDay } from "./slots";

export type AgendaMeeting = {
  id: string;
  slotId: string;
  startsAt: string;
  endsAt: string;
  locationName: string;
  status: MeetingStatus;
  otherId: string;
  otherName: string;
};

export type AgendaDay = {
  day: string;
  label: string;
  meetings: Array<AgendaMeeting & { timeLabel: string }>;
};

/** Only a scheduled meeting can be cancelled or moved. */
export function canChangeMeeting(status: MeetingStatus): boolean {
  return status === "scheduled";
}

/** Scheduled meetings (the agenda) and cancelled ones (shown apart, so the other person's cancel is visible). */
export function splitAgenda(meetings: readonly AgendaMeeting[]): { scheduled: AgendaMeeting[]; cancelled: AgendaMeeting[] } {
  return {
    scheduled: meetings.filter((m) => m.status === "scheduled"),
    cancelled: meetings.filter((m) => m.status === "cancelled"),
  };
}

/** Groups meetings by local day in the event time zone, soonest first within each day. */
export function groupAgendaByDay(meetings: readonly AgendaMeeting[], timeZone: string = DEFAULT_TIME_ZONE): AgendaDay[] {
  const days = new Map<string, AgendaDay>();
  const sorted = [...meetings].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
  for (const meeting of sorted) {
    const start = new Date(meeting.startsAt);
    const day = localDay(start, timeZone);
    const group = days.get(day) ?? { day, label: formatDayLabel(day), meetings: [] };
    group.meetings.push({ ...meeting, timeLabel: formatSlotLabel({ startsAt: start, endsAt: new Date(meeting.endsAt) }, timeZone) });
    days.set(day, group);
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}
