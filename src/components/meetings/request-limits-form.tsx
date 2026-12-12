"use client";

import { useState, useTransition } from "react";

import { saveRequestLimits } from "@/app/(app)/organize/meetings/limits/actions";
import { Field, FormActions, FormMessage, SubmitButton } from "@/components/forms/form";
import { Input } from "@/components/ui/input";
import {
  REQUEST_LIMIT_MAX,
  REQUEST_LIMIT_MIN,
  requestLimitsInput,
  type RequestLimits,
} from "@/lib/domain/request-limits";

type Props = { eventId: string; limits: RequestLimits; canEdit: boolean };
type Values = { perDay: string; pending: string };
type Errors = Partial<Record<keyof Values, string>>;

const text = (value: number | null) => (value === null ? "" : String(value));

/** The two limits. A blank box means no limit. Staff see the values but cannot change them (the database refuses too). */
export function RequestLimitsForm({ eventId, limits, canEdit }: Props) {
  const [values, setValues] = useState<Values>({ perDay: text(limits.maxRequestsPerDay), pending: text(limits.maxPendingRequests) });
  const [errors, setErrors] = useState<Errors>({});
  const [answer, setAnswer] = useState<{ error?: string; success?: string }>({});
  const [pending, startTransition] = useTransition();

  function submit() {
    // Same rules as the server action: one check, shown beside the box that is wrong.
    const parsed = requestLimitsInput.safeParse({ eventId, maxRequestsPerDay: values.perDay, maxPendingRequests: values.pending });
    const problems: Errors = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "maxRequestsPerDay") problems.perDay ??= issue.message;
        if (issue.path[0] === "maxPendingRequests") problems.pending ??= issue.message;
      }
    }
    setErrors(problems);
    setAnswer({});
    if (!parsed.success) return;

    startTransition(async () => {
      try {
        const result = await saveRequestLimits({ eventId, maxRequestsPerDay: values.perDay, maxPendingRequests: values.pending });
        setAnswer(result.ok ? { success: result.message } : { error: result.message });
      } catch {
        setAnswer({ error: "Something went wrong. Please try again." });
      }
    });
  }

  const hint = `A whole number from ${REQUEST_LIMIT_MIN} to ${REQUEST_LIMIT_MAX}. Leave it blank for no limit.`;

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
          id="limit-per-day"
          label="Requests per attendee per day"
          hint={`How many requests one attendee may send in a day (event time zone). ${hint}`}
          error={errors.perDay}
          className="content-start"
        >
          <Input
            type="number"
            inputMode="numeric"
            min={REQUEST_LIMIT_MIN}
            max={REQUEST_LIMIT_MAX}
            step={1}
            value={values.perDay}
            disabled={!canEdit || pending}
            onChange={(e) => setValues((v) => ({ ...v, perDay: e.target.value }))}
          />
        </Field>
        <Field
          id="limit-pending"
          label="Pending requests at once"
          hint={`How many requests one attendee may have waiting for an answer. ${hint}`}
          error={errors.pending}
          className="content-start"
        >
          <Input
            type="number"
            inputMode="numeric"
            min={REQUEST_LIMIT_MIN}
            max={REQUEST_LIMIT_MAX}
            step={1}
            value={values.pending}
            disabled={!canEdit || pending}
            onChange={(e) => setValues((v) => ({ ...v, pending: e.target.value }))}
          />
        </Field>
      </div>

      <p className="text-sm text-muted-foreground">
        Cancelled and declined requests still count towards the daily limit. Proposing a new time for an existing meeting is never
        limited, and meetings an organizer books are not requests.
      </p>

      {canEdit ? (
        <FormActions>
          <SubmitButton pending={pending} pendingLabel="Saving…">
            Save limits
          </SubmitButton>
          <FormMessage error={answer.error} success={answer.success} />
        </FormActions>
      ) : (
        <p className="text-sm font-medium" role="note">
          Only owners and admins can change the request limits.
        </p>
      )}
    </form>
  );
}
