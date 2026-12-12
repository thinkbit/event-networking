"use client";

import { useActionState, useEffect, useRef } from "react";

import { createEvent, updateEvent, type EventFormState } from "@/app/(app)/organize/events/actions";
import { RequiredMark } from "@/components/events/required-mark";
import { Field, FormActions, FormMessage, SubmitButton } from "@/components/forms/form";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ACTIONS } from "@/config/copy";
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

  const id = (field: EventField) => `event-${field}`;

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
                  href={`#${id(field)}`}
                  className="underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(id(field))?.focus();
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
          <Field id="event-org" label="Organization">
            <NativeSelect name="orgId" defaultValue={props.orgs[0]?.orgId}>
              {props.orgs.map((org) => (
                <option key={org.orgId} value={org.orgId}>
                  {org.orgName}
                </option>
              ))}
            </NativeSelect>
          </Field>
        ) : (
          <input type="hidden" name="orgId" value={props.orgs[0]?.orgId ?? ""} />
        ))}

      <Field id={id("name")} label={<>Event name <RequiredMark /></>} error={errors.name}>
        <Input name="name" defaultValue={initial.name} maxLength={EVENT_LIMITS.name} required />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={id("startsOn")} label={<>Start date <RequiredMark /></>} error={errors.startsOn}>
          <Input name="startsOn" type="date" defaultValue={initial.startsOn} required />
        </Field>
        <Field id={id("endsOn")} label={<>End date <RequiredMark /></>} error={errors.endsOn}>
          <Input name="endsOn" type="date" defaultValue={initial.endsOn} required />
        </Field>
      </div>

      <Field
        id={id("timeZone")}
        label="Time zone"
        error={errors.timeZone}
        hint="Meeting times are shown in this time zone. Most events in the Philippines use Asia/Manila."
      >
        <NativeSelect name="timeZone" defaultValue={initial.timeZone}>
          {timeZones.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replaceAll("_", " ")}
            </option>
          ))}
        </NativeSelect>
      </Field>

      <Field id={id("venue")} label="Venue" optional error={errors.venue}>
        <Input name="venue" defaultValue={initial.venue} maxLength={EVENT_LIMITS.venue} placeholder="e.g. Sample Convention Center, Pasay" />
      </Field>

      <Field id={id("description")} label="Description" optional error={errors.description}>
        <Textarea name="description" defaultValue={initial.description} rows={5} maxLength={EVENT_LIMITS.description} />
      </Field>

      <FormActions>
        <SubmitButton
          pending={pending}
          pendingLabel={props.mode === "create" ? ACTIONS.creating : ACTIONS.saving}
        >
          {props.mode === "create" ? "Create event" : ACTIONS.save}
        </SubmitButton>
        <FormMessage error={state.error} success={state.ok ? "Changes saved." : null} />
      </FormActions>
    </form>
  );
}
