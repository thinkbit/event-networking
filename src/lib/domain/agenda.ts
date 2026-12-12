/**
 * The attendee's personal agenda (NET-06-2): scheduled meetings by day with time, table and the
 * other person. Pure functions, no I/O. The database decides who may cancel or move a meeting.
 */
import type { MeetingStatus } from "@/lib/supabase/types";
import { formatDayLabel } from "./meeting-requests";
import { durationMinutes, formatAtAGlance, formatClockTime, formatTimeRange } from "./meeting-time";
import { DEFAULT_TIME_ZONE, localDay } from "./slots";

export type AgendaMeeting = {
  id: string;
  slotId: string;
  startsAt: string;
  endsAt: string;
  locationName: string;
  status: MeetingStatus;
  otherId: string;
  otherName: string;
  /** NET-06-5: an organizer booked this meeting for both attendees. */
  bookedByOrganizer?: boolean;
};

/** A meeting with its labels in the event time zone (12-hour clock, NET-06-4). */
export type AgendaEntry = AgendaMeeting & {
  /** "9:15–9:30 AM" */
  timeLabel: string;
  /** "9:15 AM" */
  startLabel: string;
  /** "9:15 AM · Table 4": the agenda's large headline. */
  glanceLabel: string;
  /** "9:30 AM" */
  endLabel: string;
  /** Length in whole minutes (15). */
  minutes: number;
};

export type AgendaDay = {
  day: string;
  label: string;
  meetings: AgendaEntry[];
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
    const day = localDay(new Date(meeting.startsAt), timeZone);
    const group = days.get(day) ?? { day, label: formatDayLabel(day), meetings: [] };
    group.meetings.push({
      ...meeting,
      timeLabel: formatTimeRange(meeting.startsAt, meeting.endsAt, timeZone),
      startLabel: formatClockTime(meeting.startsAt, timeZone),
      glanceLabel: formatAtAGlance(meeting.startsAt, meeting.locationName, timeZone),
      endLabel: formatClockTime(meeting.endsAt, timeZone),
      minutes: durationMinutes(meeting.startsAt, meeting.endsAt),
    });
    days.set(day, group);
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}
