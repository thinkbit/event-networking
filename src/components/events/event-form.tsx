"use client";

import { useActionState, useEffect, useRef } from "react";

import { createEvent, updateEvent, type EventFormState } from "@/app/(app)/organize/events/actions";
import { NativeSelect } from "@/components/events/native-select";
import { RequiredMark } from "@/components/events/required-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { EVENT_LIMITS, type EventField } from "@/lib/domain/events";

export type EventFormValues = {
  name: string;
  startsOn: string;
  endsOn: string;
  timeZone: string;
  venue: string;
  description: string;
};

type EventFormProps = {
  initial: EventFormValues;
  /** Zones for the picker (computed on the server so both renders agree). */
  timeZones: string[];
} & (
  | { mode: "create"; orgs: { orgId: string; orgName: string }[] }
  | { mode: "edit"; eventId: string }
);

const initialState: EventFormState = {};

const FIELD_ORDER: readonly EventField[] = ["name", "startsOn", "endsOn", "timeZone", "venue", "description"];

/** Create or edit an event: name, dates, time zone, venue, description. Validated again on the server. */
export function EventForm(props: EventFormProps) {
  const action = props.mode === "create" ? createEvent : updateEvent;
  const [state, formAction, pending] = useActionState(action, initialState);
  const { initial, timeZones } = props;
  const errors = state.errors ?? {};
  const summaryRef = useRef<HTMLDivElement>(null);
  const failed = FIELD_ORDER.filter((field) => errors[field]);

  // After a failed save, move focus to the list of problems so keyboard and screen-reader users land on it
  // (the form re-renders and would otherwise leave focus on the page body).
  useEffect(() => {
    if (failed.length > 0) summaryRef.current?.focus();
  }, [state, failed.length]);

  const fieldProps = (field: EventField) => ({
    id: `event-${field}`,
    name: field,
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? `event-${field}-error` : undefined,
  });
  const fieldError = (field: EventField) =>
    errors[field] ? (
      <p id={`event-${field}-error`} className="text-sm text-destructive">
        {errors[field]}
      </p>
    ) : null;

  return (
    <form action={formAction} className="space-y-5" noValidate>
      <p className="text-sm text-muted-foreground">
        Fields marked <span aria-hidden="true" className="text-destructive">*</span>
        <span className="sr-only">with a star</span> are required.
      </p>
      {failed.length > 0 && (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="group"
          aria-labelledby="event-errors-heading"
          className="rounded-lg border border-destructive bg-background p-4 text-sm outline-none focus:ring-[3px] focus:ring-ring/50"
        >
          <p id="event-errors-heading" className="font-medium text-destructive">
            {failed.length === 1 ? "1 thing needs fixing before this can be saved" : `${failed.length} things need fixing before this can be saved`}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {failed.map((field) => (
              <li key={field}>
                <a
                  href={`#event-${field}`}
                  className="underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(`event-${field}`)?.focus();
                  }}
                >
                  {errors[field]}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {props.mode === "edit" && <input type="hidden" name="eventId" value={props.eventId} />}
      {props.mode === "create" &&
        (props.orgs.length > 1 ? (
          <div className="space-y-1.5">
            <Label htmlFor="event-org">Organization</Label>
            <NativeSelect id="event-org" name="orgId" defaultValue={props.orgs[0]?.orgId}>
              {props.orgs.map((org) => (
                <option key={org.orgId} value={org.orgId}>
                  {org.orgName}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : (
          <input type="hidden" name="orgId" value={props.orgs[0]?.orgId ?? ""} />
        ))}

      <div className="space-y-1.5">
        <Label htmlFor="event-name">
            Event name <RequiredMark />
          </Label>
        <Input {...fieldProps("name")} defaultValue={initial.name} maxLength={EVENT_LIMITS.name} required />
        {fieldError("name")}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="event-startsOn">
            Start date <RequiredMark />
          </Label>
          <Input {...fieldProps("startsOn")} type="date" defaultValue={initial.startsOn} required />
          {fieldError("startsOn")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="event-endsOn">
            End date <RequiredMark />
          </Label>
          <Input {...fieldProps("endsOn")} type="date" defaultValue={initial.endsOn} required />
          {fieldError("endsOn")}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="event-timeZone">Time zone</Label>
        <NativeSelect
          {...fieldProps("timeZone")}
          defaultValue={initial.timeZone}
          aria-describedby={errors.timeZone ? "event-timeZone-error" : "event-timeZone-hint"}
        >
          {timeZones.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replaceAll("_", " ")}
            </option>
          ))}
        </NativeSelect>
        <p id="event-timeZone-hint" className="text-xs text-muted-foreground">
          Meeting times are shown in this time zone. Most events in the Philippines use Asia/Manila.
        </p>
        {fieldError("timeZone")}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="event-venue">Venue</Label>
        <Input {...fieldProps("venue")} defaultValue={initial.venue} maxLength={EVENT_LIMITS.venue} placeholder="e.g. Sample Convention Center, Pasay" />
        {fieldError("venue")}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="event-description">Description</Label>
        <Textarea {...fieldProps("description")} defaultValue={initial.description} rows={5} maxLength={EVENT_LIMITS.description} />
        {fieldError("description")}
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="text-sm text-muted-foreground">
          Changes saved.
        </p>
      )}

      <Button type="submit" disabled={pending} className="w-full sm:w-auto">
        {pending ? "Saving…" : props.mode === "create" ? "Create event" : "Save changes"}
      </Button>
    </form>
  );
}
