"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { saveWeights } from "@/app/(app)/organize/matchmaking/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

/** The three weights (0 to 5). Staff see the values but cannot change them (the database refuses too). */
export function WeightsForm({ eventId, weights, canEdit }: Props) {
  const [values, setValues] = useState<Record<keyof OrganizerWeights, string>>({
    sharedInterest: String(weights.sharedInterest),
    offerMeetsSeek: String(weights.offerMeetsSeek),
    groupPair: String(weights.groupPair),
  });
  const [errors, setErrors] = useState<Partial<Record<keyof OrganizerWeights, string>>>({});
  const [pending, startTransition] = useTransition();

  function submit(next: Record<keyof OrganizerWeights, string>) {
    const problems: typeof errors = {};
    for (const { key } of WEIGHT_FIELDS) {
      const n = Number(next[key]);
      if (next[key].trim() === "" || !Number.isInteger(n) || n < WEIGHT_MIN || n > WEIGHT_MAX) {
        problems[key] = `Enter a whole number from ${WEIGHT_MIN} to ${WEIGHT_MAX}.`;
      }
    }
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;

    startTransition(async () => {
      try {
        const result = await saveWeights({
          eventId,
          sharedInterest: Number(next.sharedInterest),
          offerMeetsSeek: Number(next.offerMeetsSeek),
          groupPair: Number(next.groupPair),
        });
        if (result.ok) toast.success(result.message);
        else toast.error(result.message);
      } catch {
        toast.error("Something went wrong. Please try again.");
      }
    });
  }

  const defaults: Record<keyof OrganizerWeights, string> = {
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
            <div key={key} className="grid content-start gap-1.5">
              <Label htmlFor={`weight-${key}`}>{label}</Label>
              <Input
                id={`weight-${key}`}
                type="number"
                inputMode="numeric"
                min={WEIGHT_MIN}
                max={WEIGHT_MAX}
                step={1}
                value={values[key]}
                disabled={!canEdit || pending}
                aria-invalid={errors[key] ? true : undefined}
                aria-describedby={`weight-${key}-help${errors[key] ? ` weight-${key}-error` : ""}`}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                className="h-11 sm:h-9"
              />
              <p id={`weight-${key}-help`} className="text-sm text-muted-foreground">
                {help} {valid ? `Each is worth ${n * POINTS_PER_WEIGHT} points.` : ""}
              </p>
              {errors[key] && (
                <p id={`weight-${key}-error`} role="alert" className="text-sm text-destructive">
                  {errors[key]}
                </p>
              )}
            </div>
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
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending} className="h-11 sm:h-9">
            {pending ? "Saving…" : "Save weights"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            className="h-11 sm:h-9"
            onClick={() => {
              setValues(defaults);
              submit(defaults);
            }}
          >
            Reset to defaults
          </Button>
        </div>
      ) : (
        <p className="text-sm font-medium" role="note">
          Only owners and admins can change the weights. You can still preview recommendations.
        </p>
      )}
    </form>
  );
}
