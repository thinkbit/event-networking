"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";

import { duplicateEvent, type DuplicateFormState } from "@/app/(app)/organize/events/duplicate-actions";
import { RequiredMark } from "@/components/events/required-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { planWindowDays, sameLengthEnd, type DuplicateField } from "@/lib/domain/event-duplicate";
import { EVENT_LIMITS } from "@/lib/domain/events";
import { formatEventDay } from "@/lib/format";

type DuplicateEventFormProps = {
  eventId: string;
  /** "<source name> (copy)", editable. */
  defaultName: string;
  source: { startsOn: string; endsOn: string };
  /** Local days of the source's meeting windows, in order (for the preview). */
  windowDays: string[];
};

const initialState: DuplicateFormState = {};
const FIELD_ORDER: readonly DuplicateField[] = ["name", "startsOn", "endsOn"];

/**
 * The duplicate form: name and the copy's dates (blank until the organizer enters them). Typing a
 * start date fills the end date with the same length as the source, and a live note says where the
 * meeting windows will land. Validated again on the server.
 */
export function DuplicateEventForm({ eventId, defaultName, source, windowDays }: DuplicateEventFormProps) {
  const [state, formAction, pending] = useActionState(duplicateEvent, initialState);
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [endTouched, setEndTouched] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const previewId = useId();
  const errors = state.errors ?? {};
  const failed = FIELD_ORDER.filter((field) => errors[field]);

  // After a failed submit, move focus to the problems (the form re-renders and would leave it on the body).
  useEffect(() => {
    if (failed.length > 0) summaryRef.current?.focus();
    else if (state.error) errorRef.current?.focus();
  }, [state, failed.length]);

  const plan = startsOn && endsOn ? planWindowDays(source, windowDays, startsOn, endsOn) : null;

  const fieldProps = (field: DuplicateField) => ({
    id: `duplicate-${field}`,
    name: field,
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? `duplicate-${field}-error` : undefined,
  });
  const fieldError = (field: DuplicateField) =>
    errors[field] ? (
      <p id={`duplicate-${field}-error`} className="text-sm text-destructive">
        {errors[field]}
      </p>
    ) : null;

  return (
    <form action={formAction} className="space-y-5" noValidate>
      <input type="hidden" name="eventId" value={eventId} />
      <p className="text-sm text-muted-foreground">
        Fields marked <span aria-hidden="true" className="text-destructive">*</span>
        <span className="sr-only">with a star</span> are required.
      </p>

      {failed.length > 0 && (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="group"
          aria-labelledby="duplicate-errors-heading"
          className="rounded-lg border border-destructive bg-background p-4 text-sm outline-none focus:ring-[3px] focus:ring-ring/50"
        >
          <p id="duplicate-errors-heading" className="font-medium text-destructive">
            {failed.length === 1 ? "1 thing needs fixing before the copy can be made" : `${failed.length} things need fixing before the copy can be made`}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {failed.map((field) => (
              <li key={field}>
                <a
                  href={`#duplicate-${field}`}
                  className="underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(`duplicate-${field}`)?.focus();
                  }}
                >
                  {errors[field]}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="duplicate-name">
          Name of the new event <RequiredMark />
        </Label>
        <Input {...fieldProps("name")} defaultValue={defaultName} maxLength={EVENT_LIMITS.name} required />
        {fieldError("name")}
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Dates of the new event</legend>
        <p id="duplicate-dates-hint" className="text-xs text-muted-foreground">
          The original runs {formatEventDay(source.startsOn)} to {formatEventDay(source.endsOn)}. Meeting windows move by the same number
          of days as the start date and keep their times.
        </p>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="duplicate-startsOn">
              Start date <RequiredMark />
            </Label>
            <Input
              {...fieldProps("startsOn")}
              aria-describedby={[errors.startsOn ? "duplicate-startsOn-error" : null, "duplicate-dates-hint"].filter(Boolean).join(" ")}
              type="date"
              value={startsOn}
              onChange={(e) => {
                const value = e.target.value;
                setStartsOn(value);
                if (!endTouched) setEndsOn(sameLengthEnd(source, value) ?? "");
              }}
              required
            />
            {fieldError("startsOn")}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="duplicate-endsOn">
              End date <RequiredMark />
            </Label>
            <Input
              {...fieldProps("endsOn")}
              type="date"
              value={endsOn}
              min={startsOn || undefined}
              onChange={(e) => {
                setEndsOn(e.target.value);
                setEndTouched(true);
              }}
              required
            />
            {fieldError("endsOn")}
          </div>
        </div>
        <p id={previewId} aria-live="polite" className="text-sm text-muted-foreground">
          {windowDays.length === 0
            ? "The original has no meeting windows."
            : !plan
              ? "Enter the dates to see where the meeting windows land."
              : plan.skipped.length === 0
                ? `All ${plan.kept.length} meeting ${plan.kept.length === 1 ? "window moves" : "windows move"} to the new dates.`
                : `${plan.skipped.length} of ${windowDays.length} meeting ${windowDays.length === 1 ? "window falls" : "windows fall"} outside these dates and will not be copied.`}
        </p>
      </fieldset>

      {state.error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="text-sm text-destructive outline-none">
          {state.error}
        </p>
      )}

      <Button type="submit" disabled={pending} className="w-full sm:w-auto">
        {pending ? "Duplicating…" : "Duplicate event"}
      </Button>
    </form>
  );
}
