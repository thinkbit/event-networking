"use client";

import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { CalendarClock, Coffee, Lock, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import {
  deleteWindow,
  saveWindow,
} from "@/app/(app)/organize/schedule/actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { Field } from "@/components/forms/form";
import { Section } from "@/components/page/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Notice } from "@/components/ui/notice";
import { ACTIONS } from "@/config/copy";
import {
  BREAK_ISSUE_MESSAGES,
  checkBreaks,
  checkWindowTimes,
  eventDays,
  findOverlappingWindow,
  fittingSlotLengths,
  formatBreaks,
  formatDayLabel,
  previewWindowSlots,
  SCHEDULE_ERRORS,
  WINDOW_ISSUE_MESSAGES,
  WINDOW_MAX_SLOT_MINUTES,
  WINDOW_MIN_SLOT_MINUTES,
  suggestBreak,
  windowRange,
  type BreakDraft,
} from "@/lib/domain/schedule";
import { formatLocalTime, formatSlotLabel, MAX_BREAKS_PER_WINDOW } from "@/lib/domain/slots";
import type { ScheduleWindow } from "@/lib/schedule/data";

type Props = {
  eventId: string;
  timeZone: string;
  startsOn: string;
  endsOn: string;
  windows: ScheduleWindow[];
};

type Draft = {
  windowId: string | null;
  day: string;
  startTime: string;
  endTime: string;
  slotMinutes: string;
  /** NET-05-5: breaks inside the window, local "HH:mm". */
  breaks: BreakDraft[];
};

const toRange = (startAt: string, endAt: string) => ({
  startsAt: new Date(startAt),
  endsAt: new Date(endAt),
});

const editButtonId = (windowId: string) => `edit-window-${windowId}`;

export function WindowManager({
  eventId,
  timeZone,
  startsOn,
  endsOn,
  windows,
}: Props) {
  const days = useMemo(() => eventDays(startsOn, endsOn), [startsOn, endsOn]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [lockedNotice, setLockedNotice] = useState<string | null>(null);
  const baseId = useId();
  const addButtonId = `${baseId}-add`;
  const formId = `${baseId}-form`;

  // Keyboard focus (NET-05-4): the form takes the focus when it opens (WindowForm), and when it
  // closes the focus goes back to the button that opened it. After a delete the row is gone, so the
  // focus goes to "Add window" (or the open form) instead of falling to the top of the page.
  const focusNext = useRef<string[] | null>(null);
  const deletingId = useRef<string | null>(null);
  useEffect(() => {
    if (deletingId.current && !windows.some((w) => w.id === deletingId.current)) {
      deletingId.current = null;
      focusNext.current = [addButtonId, `${formId}-day`];
    }
    const ids = focusNext.current;
    if (!ids) return;
    const target = ids.map((id) => document.getElementById(id)).find((el) => el !== null);
    if (target) {
      focusNext.current = null;
      target.focus();
    }
  });

  function closeForm() {
    focusNext.current = draft?.windowId ? [editButtonId(draft.windowId), addButtonId] : [addButtonId];
    setDraft(null);
  }

  const byDay = useMemo(() => {
    const map = new Map<string, ScheduleWindow[]>();
    for (const w of windows) map.set(w.day, [...(map.get(w.day) ?? []), w]);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [windows]);

  function startAdd() {
    setLockedNotice(null);
    const day =
      days.find((d) => !windows.some((w) => w.day === d)) ?? days[0] ?? "";
    setDraft({
      windowId: null,
      day,
      startTime: "09:00",
      endTime: "12:00",
      slotMinutes: "15",
      breaks: [],
    });
  }

  function startEdit(w: ScheduleWindow) {
    if (w.locked) {
      setDraft(null);
      setLockedNotice(w.id);
      toast.error(SCHEDULE_ERRORS.windowLocked);
      return;
    }
    setLockedNotice(null);
    setDraft({
      windowId: w.id,
      day: w.day,
      startTime: formatLocalTime(new Date(w.startAt), timeZone),
      endTime: formatLocalTime(new Date(w.endAt), timeZone),
      slotMinutes: String(w.slotMinutes),
      breaks: w.breaks,
    });
  }

  return (
    <Section
      title="Meeting windows"
      description={
        <>
          When meetings can happen on each event day. Each window is split into
          bookable slots of {WINDOW_MIN_SLOT_MINUTES}–{WINDOW_MAX_SLOT_MINUTES}{" "}
          minutes. Times are in the event time zone ({timeZone}).
        </>
      }
      actions={
        !draft && (
          <Button id={addButtonId} onClick={startAdd} disabled={days.length === 0}>
            <Plus aria-hidden="true" />
            Add window
          </Button>
        )
      }
      contentClassName="space-y-6"
    >
      {draft && (
        <WindowForm
          id={formId}
          eventId={eventId}
          timeZone={timeZone}
          days={days}
          draft={draft}
          windows={windows}
          onChange={setDraft}
          onDone={closeForm}
        />
      )}

      {windows.length === 0 && !draft ? (
        <EmptyState
          icon={CalendarClock}
          headingLevel="h3"
          title="No meeting windows yet"
          description="Add a window, e.g. 09:00–12:00 in 15-minute slots, so attendees can request meetings."
        />
      ) : (
        byDay.map(([day, list]) => (
          <section
            key={day}
            aria-labelledby={`day-${day}`}
            className="space-y-3"
          >
            <h3
              id={`day-${day}`}
              className="text-sm font-semibold text-muted-foreground"
            >
              {formatDayLabel(day)}
            </h3>
            <ul className="space-y-3">
              {list.map((w) => (
                <WindowRow
                  key={w.id}
                  window={w}
                  timeZone={timeZone}
                  showLockedNotice={lockedNotice === w.id}
                  onEdit={() => startEdit(w)}
                  onDeleting={(deleting) => {
                    deletingId.current = deleting ? w.id : null;
                  }}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </Section>
  );
}

function WindowRow({
  window: w,
  timeZone,
  showLockedNotice,
  onEdit,
  onDeleting,
}: {
  window: ScheduleWindow;
  timeZone: string;
  showLockedNotice: boolean;
  onEdit: () => void;
  /** Tells the list a delete is on its way (true) or failed (false), so it can move the focus once the row is gone. */
  onDeleting: (deleting: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const label = formatSlotLabel(toRange(w.startAt, w.endAt), timeZone);
  const bookedCount = w.slots.filter((s) => s.booked).length;

  function remove() {
    if (w.locked) {
      toast.error(SCHEDULE_ERRORS.windowLocked);
      return Promise.resolve();
    }
    onDeleting(true);
    return new Promise<void>((resolve) => {
      startTransition(async () => {
        const result = await deleteWindow({ id: w.id });
        if (result.ok) toast.success(result.message);
        else {
          onDeleting(false);
          toast.error(result.message);
        }
        resolve();
      });
    });
  }

  return (
    <li className="rounded-lg border p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="font-medium tabular-nums">{label}</p>
          <p className="text-sm text-muted-foreground">
            {w.slots.length} slots of {w.slotMinutes} min
          </p>
          {w.breaks.length > 0 && (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Coffee aria-hidden="true" className="size-4 shrink-0" />
              {w.breaks.length === 1 ? "Break" : "Breaks"} {formatBreaks(w.breaks)} (no meetings)
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {w.locked ? (
              <Badge variant="secondary">
                <Lock aria-hidden="true" />
                {bookedCount} booked {bookedCount === 1 ? "slot" : "slots"}
              </Badge>
            ) : (
              <Badge variant="outline">No bookings</Badge>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            id={editButtonId(w.id)}
            variant="outline"
            size="sm"
            onClick={onEdit}
            aria-label={`Edit window ${label}`}
          >
            <Pencil aria-hidden="true" />
            Edit
          </Button>
          {w.locked ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={remove}
              aria-label={`Delete window ${label}`}
            >
              <Trash2 aria-hidden="true" />
              {ACTIONS.delete}
            </Button>
          ) : (
            <ConfirmDialog
              title={`Delete window ${label}?`}
              description="Its slots are deleted too. Nobody has booked a slot in this window, so no meeting is affected."
              confirmLabel={ACTIONS.delete}
              pendingLabel={ACTIONS.deleting}
              pending={pending}
              onConfirm={remove}
              trigger={
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Delete window ${label}`}
                >
                  <Trash2 aria-hidden="true" />
                  {ACTIONS.delete}
                </Button>
              }
            />
          )}
        </div>
      </div>

      {(showLockedNotice || w.locked) && (
        <Notice variant={showLockedNotice ? "error" : "info"} className="mt-3">
          {SCHEDULE_ERRORS.windowLocked}
        </Notice>
      )}

      <details className="mt-3">
        <summary className="cursor-pointer text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm w-fit">
          Show slots{bookedCount > 0 && ` (${bookedCount} booked, marked with a lock)`}
        </summary>
        <ul
          className="mt-2 flex flex-wrap gap-1.5"
          aria-label={`Slots of ${label}`}
        >
          {w.slots.map((s) => (
            <li key={s.id}>
              <Badge
                variant={s.booked ? "secondary" : "outline"}
                className="tabular-nums"
              >
                {s.booked && <Lock aria-hidden="true" />}
                {formatSlotLabel(toRange(s.startsAt, s.endsAt), timeZone)}
                {s.booked && <span className="sr-only"> (booked)</span>}
              </Badge>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

function WindowForm({
  id,
  eventId,
  timeZone,
  days,
  draft,
  windows,
  onChange,
  onDone,
}: {
  /** Base id of the form's fields (`<id>-day` is the first one). */
  id: string;
  eventId: string;
  timeZone: string;
  days: string[];
  draft: Draft;
  windows: ScheduleWindow[];
  onChange: (d: Draft) => void;
  onDone: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);

  // Opening the form (Add window or Edit) moves the focus to its first field, and scrolls it into
  // view, so keyboard and screen reader users land in the form instead of staying on the button.
  useEffect(() => {
    document.getElementById(`${id}-day`)?.focus();
  }, [id, draft.windowId]);

  const slotMinutes = Number(draft.slotMinutes);
  const timesComplete =
    /^\d{2}:\d{2}$/.test(draft.startTime) &&
    /^\d{2}:\d{2}$/.test(draft.endTime) &&
    draft.day !== "";
  const issue = timesComplete
    ? checkWindowTimes(draft.startTime, draft.endTime, slotMinutes)
    : null;
  const breakCheck = timesComplete && !issue ? checkBreaks(draft.startTime, draft.endTime, draft.breaks) : null;

  const overlap = useMemo(() => {
    if (!timesComplete || issue) return null;
    const range = windowRange({ ...draft, slotMinutes }, timeZone);
    return findOverlappingWindow(
      range,
      windows.map((w) => ({ id: w.id, ...toRange(w.startAt, w.endAt) })),
      draft.windowId,
    );
  }, [draft, slotMinutes, issue, timesComplete, timeZone, windows]);

  const preview = useMemo(
    () =>
      timesComplete && !issue && !breakCheck
        ? previewWindowSlots({ ...draft, slotMinutes, breakTimes: draft.breaks }, timeZone)
        : [],
    [draft, slotMinutes, issue, breakCheck, timesComplete, timeZone],
  );
  const fitting =
    timesComplete && issue === "slot_does_not_fit"
      ? fittingSlotLengths(draft.startTime, draft.endTime)
      : [];

  const clientError = !timesComplete
    ? null
    : issue
      ? WINDOW_ISSUE_MESSAGES[issue]
      : breakCheck
        ? `${BREAK_ISSUE_MESSAGES[breakCheck.issue]} (break ${breakCheck.index + 1})`
        : preview.length === 0
          ? SCHEDULE_ERRORS.breaksLeaveNoSlot
          : overlap
        ? `${SCHEDULE_ERRORS.windowOverlap} (${formatSlotLabel(overlap, timeZone)} on ${formatDayLabel(
            windows.find((w) => w.id === overlap.id)?.day ?? draft.day,
          )})`
        : null;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setServerError(null);
    startTransition(async () => {
      const result = await saveWindow({
        eventId,
        windowId: draft.windowId,
        day: draft.day,
        startTime: draft.startTime,
        endTime: draft.endTime,
        slotMinutes: draft.slotMinutes,
        breaks: draft.breaks,
      });
      if (result.ok) {
        toast.success(result.message);
        onDone();
      } else {
        setServerError(result.message);
      }
    });
  }

  const set = (patch: Partial<Draft>) => {
    setServerError(null);
    onChange({ ...draft, ...patch });
  };
  const errorId = `${id}-error`;
  const message = serverError ?? clientError;
  // Which fields the message is about: they get aria-invalid and point to it (aria-describedby).
  const describedBy = message ? errorId : undefined;
  const badStart = !serverError && Boolean(overlap);
  const badEnd = !serverError && (issue === "end_before_start" || Boolean(overlap));
  const badSlot = !serverError && (issue === "slot_out_of_range" || issue === "slot_does_not_fit");
  // The break the message is about (all of them when they leave no slot).
  const noSlotLeft = !serverError && !issue && !breakCheck && timesComplete && preview.length === 0;
  const badBreak = (index: number) => !serverError && (breakCheck?.index === index || noSlotLeft);

  const addBreakId = `${id}-add-break`;
  const breakStartId = (index: number) => `${id}-break-${index}-start`;
  // Focus after adding (the new break's start) or removing a break ("Add break").
  const focusBreak = useRef<string | null>(null);
  useEffect(() => {
    if (!focusBreak.current) return;
    const target = document.getElementById(focusBreak.current);
    if (target) {
      focusBreak.current = null;
      target.focus();
    }
  });

  function addBreak() {
    focusBreak.current = breakStartId(draft.breaks.length);
    set({ breaks: [...draft.breaks, suggestBreak({ ...draft, slotMinutes: Number(draft.slotMinutes) })] });
  }

  function updateBreak(index: number, patch: Partial<BreakDraft>) {
    set({ breaks: draft.breaks.map((b, i) => (i === index ? { ...b, ...patch } : b)) });
  }

  function removeBreak(index: number) {
    focusBreak.current = addBreakId;
    set({ breaks: draft.breaks.filter((_, i) => i !== index) });
  }

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !pending) {
          e.preventDefault();
          onDone();
        }
      }}
      className="space-y-4 rounded-lg border bg-muted/30 p-3 sm:p-4"
      aria-labelledby={`${id}-title`}
    >
      <h3 id={`${id}-title`} className="font-medium">
        {draft.windowId ? "Edit window" : "New window"}
      </h3>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field id={`${id}-day`} label="Day">
          <NativeSelect
            value={draft.day}
            onChange={(e) => set({ day: e.target.value })}
            required
          >
            {days.map((d) => (
              <option key={d} value={d}>
                {formatDayLabel(d)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id={`${id}-start`} label="Start">
          <Input
            type="time"
            step={60}
            value={draft.startTime}
            onChange={(e) => set({ startTime: e.target.value.slice(0, 5) })}
            aria-invalid={badStart || undefined}
            aria-describedby={badStart ? describedBy : undefined}
            required
          />
        </Field>
        <Field id={`${id}-end`} label="End">
          <Input
            type="time"
            step={60}
            value={draft.endTime}
            onChange={(e) => set({ endTime: e.target.value.slice(0, 5) })}
            aria-invalid={badEnd || undefined}
            aria-describedby={badEnd ? describedBy : undefined}
            required
          />
        </Field>
        <Field id={`${id}-slot`} label="Slot length (minutes)">
          <Input
            type="number"
            inputMode="numeric"
            min={WINDOW_MIN_SLOT_MINUTES}
            max={WINDOW_MAX_SLOT_MINUTES}
            step={1}
            value={draft.slotMinutes}
            onChange={(e) => set({ slotMinutes: e.target.value })}
            aria-invalid={badSlot || undefined}
            aria-describedby={badSlot ? describedBy : undefined}
            required
          />
        </Field>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Breaks</legend>
        <p className="text-sm text-muted-foreground">
          No meetings are booked during a break, e.g. 10:30–10:45 for coffee. Breaks must be inside the window.
        </p>
        {draft.breaks.length > 0 && (
          <ul className="space-y-3">
            {draft.breaks.map((b, index) => (
              <li key={index} className="flex flex-wrap items-end gap-2">
                <Field id={breakStartId(index)} label={`Break ${index + 1} start`} className="w-36">
                  <Input
                    type="time"
                    step={60}
                    value={b.start}
                    onChange={(e) => updateBreak(index, { start: e.target.value.slice(0, 5) })}
                    aria-invalid={badBreak(index) || undefined}
                    aria-describedby={badBreak(index) ? describedBy : undefined}
                    required
                  />
                </Field>
                <Field id={`${id}-break-${index}-end`} label={`Break ${index + 1} end`} className="w-36">
                  <Input
                    type="time"
                    step={60}
                    value={b.end}
                    onChange={(e) => updateBreak(index, { end: e.target.value.slice(0, 5) })}
                    aria-invalid={badBreak(index) || undefined}
                    aria-describedby={badBreak(index) ? describedBy : undefined}
                    required
                  />
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => removeBreak(index)}
                  disabled={pending}
                  aria-label={`Remove break ${index + 1}`}
                >
                  <X aria-hidden="true" />
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Button
          id={addBreakId}
          type="button"
          variant="outline"
          size="sm"
          onClick={addBreak}
          disabled={pending || draft.breaks.length >= MAX_BREAKS_PER_WINDOW}
        >
          <Coffee aria-hidden="true" />
          Add break
        </Button>
      </fieldset>

      <div aria-live="polite" className="space-y-1 text-sm">
        {message ? (
          <p id={errorId} className="text-destructive">
            {message}
            {fitting.length > 0 &&
              !serverError &&
              ` Lengths that fit: ${fitting.join(", ")} min.`}
          </p>
        ) : preview.length > 0 ? (
          <p className="text-muted-foreground">
            {preview.length} slots: {formatSlotLabel(preview[0], timeZone)}
            {preview.length > 1 && (
              <> … {formatSlotLabel(preview[preview.length - 1], timeZone)}</>
            )}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={pending || Boolean(clientError)}
          className="w-full sm:w-auto"
        >
          {pending
            ? ACTIONS.saving
            : draft.windowId
              ? "Save and regenerate slots"
              : "Add window"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={onDone}
          disabled={pending}
          className="w-full sm:w-auto"
        >
          {ACTIONS.cancel}
        </Button>
      </div>
    </form>
  );
}
