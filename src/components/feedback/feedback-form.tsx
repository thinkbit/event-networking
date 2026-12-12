"use client";

import { useState, useTransition } from "react";

import { saveMeetingFeedback } from "@/app/(app)/agenda/feedback-actions";
import { Field, FormActions, FormMessage, SubmitButton } from "@/components/forms/form";
import { Textarea } from "@/components/ui/textarea";
import { FEEDBACK_NOTE_MAX_LENGTH, type MyFeedback } from "@/lib/domain/meeting-feedback";
import { normalizeNote } from "@/lib/domain/contacts";
import { charLength } from "@/lib/domain/profile-input";

type Props = {
  meetingId: string;
  /** The other person, for the accessible names. */
  name: string;
  /** The caller's earlier feedback, or null. Only the caller can read it. */
  initial: MyFeedback | null;
};

const CHOICES = [
  { value: "yes", label: "Useful" },
  { value: "no", label: "Not useful" },
] as const;

const toChoice = (useful: boolean | null | undefined): "yes" | "no" | "" => (useful === true ? "yes" : useful === false ? "no" : "");

/**
 * The attendee's private feedback on a finished meeting (NET-07-5): useful or not useful, and an optional
 * note of up to 1,000 characters (plain text). Only the person who wrote it can read it back; organizers
 * see totals only. A failed save keeps what was typed. The answer of the form is the always-present live
 * region next to the button (FormMessage).
 */
export function FeedbackForm({ meetingId, name, initial }: Props) {
  const [choice, setChoice] = useState<"yes" | "no" | "">(toChoice(initial?.useful));
  const [note, setNote] = useState(initial?.note ?? "");
  const [choiceError, setChoiceError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const length = charLength(normalizeNote(note) ?? "");
  const tooLong = length > FEEDBACK_NOTE_MAX_LENGTH;
  const group = `useful-${meetingId}`;
  const noteId = `feedback-note-${meetingId}`;

  function save() {
    if (pending) return;
    setError(null);
    setSuccess(null);
    if (choice === "") {
      setChoiceError("Choose Useful or Not useful.");
      return;
    }
    setChoiceError(null);
    if (tooLong) return;
    startTransition(async () => {
      const result = await saveMeetingFeedback({ meetingId, useful: choice, note });
      if (result.ok) {
        setNote(result.note ?? "");
        setSuccess("Feedback saved.");
      } else {
        setError(result.error); // the choice and the note stay, so nothing typed is lost
      }
    });
  }

  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <fieldset className="space-y-2" aria-describedby={choiceError ? `${group}-error` : undefined}>
        <legend className="text-sm font-medium">Was your meeting with {name} useful?</legend>
        <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
          {CHOICES.map((option) => (
            <label
              key={option.value}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm has-[:checked]:border-brand has-[:checked]:bg-accent has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50"
            >
              <input
                type="radio"
                name={group}
                value={option.value}
                checked={choice === option.value}
                onChange={() => {
                  setChoice(option.value);
                  setChoiceError(null);
                  setSuccess(null);
                }}
                className="accent-(--brand)"
              />
              {option.label}
            </label>
          ))}
        </div>
        {choiceError && (
          <p id={`${group}-error`} role="alert" className="text-sm text-destructive">
            {choiceError}
          </p>
        )}
      </fieldset>

      <Field
        id={noteId}
        label={`Note about your meeting with ${name}`}
        optional
        error={tooLong ? `${(length - FEEDBACK_NOTE_MAX_LENGTH).toLocaleString("en-PH")} characters over the limit of ${FEEDBACK_NOTE_MAX_LENGTH.toLocaleString("en-PH")}` : null}
        hint={`${length.toLocaleString("en-PH")} / ${FEEDBACK_NOTE_MAX_LENGTH.toLocaleString("en-PH")} characters · Only you can see your feedback. Organizers see totals only.`}
      >
        <Textarea
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setSuccess(null);
          }}
          rows={3}
          className="max-h-48 resize-none"
        />
      </Field>

      <FormActions>
        <SubmitButton pending={pending} pendingLabel="Saving…" disabled={tooLong} className="h-11 sm:h-9">
          Save feedback
        </SubmitButton>
        <FormMessage error={error} success={success} />
      </FormActions>
    </form>
  );
}
