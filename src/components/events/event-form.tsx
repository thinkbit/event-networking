"use client";

import { useActionState } from "react";

import { createEvent, updateEvent, type EventFormState } from "@/app/(app)/organize/events/actions";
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

/** Create or edit an event: name, dates, time zone, venue, description. Validated again on the server. */
export function EventForm(props: EventFormProps) {
  const action = props.mode === "create" ? createEvent : updateEvent;
  const [state, formAction, pending] = useActionState(action, initialState);
  const { initial, timeZones } = props;
  const errors = state.errors ?? {};

  const id = (field: EventField) => `event-${field}`;

  return (
    <form action={formAction} className="space-y-5" noValidate>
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

      <Field id={id("name")} label="Event name" error={errors.name}>
        <Input name="name" defaultValue={initial.name} maxLength={EVENT_LIMITS.name} required />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={id("startsOn")} label="Start date" error={errors.startsOn}>
          <Input name="startsOn" type="date" defaultValue={initial.startsOn} required />
        </Field>
        <Field id={id("endsOn")} label="End date" error={errors.endsOn}>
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
