"use client";

import { useState, useTransition } from "react";

import { saveWeights } from "@/app/(app)/organize/matchmaking/actions";
import { Field, FormActions, FormMessage, SubmitButton } from "@/components/forms/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_ORGANIZER_WEIGHTS,
  POINTS_PER_WEIGHT,
  WEIGHT_FIELDS,
  WEIGHT_MAX,
  WEIGHT_MIN,
  isDefaultWeights,
  type OrganizerWeights,
} from "@/lib/domain/matchmaking-settings";

type Props = { eventId: string; weights: OrganizerWeights; canEdit: boolean };
type Values = Record<keyof OrganizerWeights, string>;

/** The three weights (0 to 5). Staff see the values but cannot change them (the database refuses too). */
export function WeightsForm({ eventId, weights, canEdit }: Props) {
  const [values, setValues] = useState<Values>({
    sharedInterest: String(weights.sharedInterest),
    offerMeetsSeek: String(weights.offerMeetsSeek),
    groupPair: String(weights.groupPair),
  });
  const [errors, setErrors] = useState<Partial<Record<keyof OrganizerWeights, string>>>({});
  const [answer, setAnswer] = useState<{ error?: string; success?: string }>({});
  const [pending, startTransition] = useTransition();

  function submit(next: Values) {
    const problems: typeof errors = {};
    for (const { key } of WEIGHT_FIELDS) {
      const n = Number(next[key]);
      if (next[key].trim() === "" || !Number.isInteger(n) || n < WEIGHT_MIN || n > WEIGHT_MAX) {
        problems[key] = `Enter a whole number from ${WEIGHT_MIN} to ${WEIGHT_MAX}.`;
      }
    }
    setErrors(problems);
    setAnswer({});
    if (Object.keys(problems).length > 0) return;

    startTransition(async () => {
      try {
        const result = await saveWeights({
          eventId,
          sharedInterest: Number(next.sharedInterest),
          offerMeetsSeek: Number(next.offerMeetsSeek),
          groupPair: Number(next.groupPair),
        });
        setAnswer(result.ok ? { success: result.message } : { error: result.message });
      } catch {
        setAnswer({ error: "Something went wrong. Please try again." });
      }
    });
  }

  const defaults: Values = {
    sharedInterest: String(DEFAULT_ORGANIZER_WEIGHTS.sharedInterest),
    offerMeetsSeek: String(DEFAULT_ORGANIZER_WEIGHTS.offerMeetsSeek),
    groupPair: String(DEFAULT_ORGANIZER_WEIGHTS.groupPair),
  };

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit(values);
      }}
    >
      <div className="grid gap-5 sm:grid-cols-3">
        {WEIGHT_FIELDS.map(({ key, label, help }) => {
          const n = Number(values[key]);
          const valid = values[key].trim() !== "" && Number.isInteger(n) && n >= WEIGHT_MIN && n <= WEIGHT_MAX;
          return (
            <Field
              key={key}
              id={`weight-${key}`}
              label={label}
              hint={`${help} ${valid ? `Each is worth ${n * POINTS_PER_WEIGHT} points.` : ""}`.trim()}
              error={errors[key]}
              className="content-start"
            >
              <Input
                type="number"
                inputMode="numeric"
                min={WEIGHT_MIN}
                max={WEIGHT_MAX}
                step={1}
                value={values[key]}
                disabled={!canEdit || pending}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
              />
            </Field>
          );
        })}
      </div>

      <p className="text-sm text-muted-foreground">
        Each weight is a whole number from {WEIGHT_MIN} to {WEIGHT_MAX}; {WEIGHT_MIN} switches that factor off. One step is{" "}
        {POINTS_PER_WEIGHT} points. The defaults are {DEFAULT_ORGANIZER_WEIGHTS.sharedInterest}, {DEFAULT_ORGANIZER_WEIGHTS.offerMeetsSeek} and{" "}
        {DEFAULT_ORGANIZER_WEIGHTS.groupPair}.{" "}
        {isDefaultWeights(weights) ? "This event uses the defaults." : "This event uses custom weights."}
      </p>

      {canEdit ? (
        <FormActions>
          <SubmitButton pending={pending} pendingLabel="Saving…">
            Save weights
          </SubmitButton>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => {
              setValues(defaults);
              submit(defaults);
            }}
          >
            Restore defaults
          </Button>
          <FormMessage error={answer.error} success={answer.success} />
        </FormActions>
      ) : (
        <p className="text-sm font-medium" role="note">
          Only owners and admins can change the weights. You can still preview recommendations.
        </p>
      )}
    </form>
  );
}
