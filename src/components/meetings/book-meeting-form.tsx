"use client";

import { useState, useTransition } from "react";
import { CalendarPlus } from "lucide-react";

import { bookMeeting } from "@/app/(app)/organize/meetings/book/actions";
import { Field, FormActions, FormMessage, SubmitButton } from "@/components/forms/form";
import { NativeSelect } from "@/components/ui/native-select";
import { organizerBookingInput } from "@/lib/domain/organizer-booking";
import type { SlotDay } from "@/lib/domain/meeting-requests";
import type { BookingPerson } from "@/lib/meetings/booking";

type Props = { eventId: string; people: BookingPerson[]; peopleTruncated: boolean; days: SlotDay[] };
type Values = { attendeeA: string; attendeeB: string; slotId: string };
type Errors = Partial<Record<keyof Values, string>>;

const EMPTY: Values = { attendeeA: "", attendeeB: "", slotId: "" };

function personLabel(person: BookingPerson): string {
  const detail = [person.company, person.groupName].filter(Boolean).join(", ");
  return detail ? `${person.name} (${detail})` : person.name;
}

/** Two attendees and a slot. The table is assigned like when a request is accepted. */
export function BookMeetingForm({ eventId, people, peopleTruncated, days }: Props) {
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [answer, setAnswer] = useState<{ error?: string; success?: string }>({});
  const [pending, startTransition] = useTransition();

  const set = (key: keyof Values) => (e: React.ChangeEvent<HTMLSelectElement>) => setValues((v) => ({ ...v, [key]: e.target.value }));

  function submit() {
    const parsed = organizerBookingInput.safeParse({ eventId, ...values });
    const problems: Errors = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "attendeeA" || key === "attendeeB" || key === "slotId") problems[key] ??= issue.message;
      }
    }
    setErrors(problems);
    setAnswer({});
    if (!parsed.success) return;

    startTransition(async () => {
      try {
        const result = await bookMeeting({ eventId, ...values });
        if (result.ok) {
          setAnswer({ success: result.message });
          setValues(EMPTY);
        } else {
          setAnswer({ error: result.message });
        }
      } catch {
        setAnswer({ error: "Something went wrong. Please try again." });
      }
    });
  }

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          id="book-attendee-a"
          label="First attendee"
          error={errors.attendeeA}
          hint={peopleTruncated ? `Only the first ${people.length} attendees by name are listed.` : undefined}
        >
          <NativeSelect value={values.attendeeA} onChange={set("attendeeA")} disabled={pending}>
            <option value="">Choose an attendee</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {personLabel(person)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="book-attendee-b" label="Second attendee" error={errors.attendeeB}>
          <NativeSelect value={values.attendeeB} onChange={set("attendeeB")} disabled={pending}>
            <option value="">Choose an attendee</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {personLabel(person)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <Field
        id="book-slot"
        label="Time slot"
        error={errors.slotId}
        hint="Only slots that are not over yet. The table is assigned the same way as when an attendee accepts a request."
      >
        <NativeSelect value={values.slotId} onChange={set("slotId")} disabled={pending}>
          <option value="">Choose a time slot</option>
          {days.map((day) => (
            <optgroup key={day.day} label={day.label}>
              {day.slots.map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slot.label}
                </option>
              ))}
            </optgroup>
          ))}
        </NativeSelect>
      </Field>

      <FormActions>
        <SubmitButton pending={pending} pendingLabel="Booking…">
          <CalendarPlus aria-hidden="true" />
          Book meeting
        </SubmitButton>
        <FormMessage error={answer.error} success={answer.success} />
      </FormActions>
    </form>
  );
}
