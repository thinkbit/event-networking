import { CheckCircle2 } from "lucide-react";

import { Progress } from "@/components/ui/progress";
import type { ProfileCompleteness } from "@/lib/domain/profile";

/** Percentage bar plus the names of the fields still missing. */
export function CompletenessMeter({ completeness }: { completeness: ProfileCompleteness }) {
  const { percent, missing } = completeness;
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <p id="completeness-label" className="text-sm font-medium">
          Profile completeness
        </p>
        <p className="text-2xl font-semibold tabular-nums">{percent}%</p>
      </div>
      <Progress value={percent} aria-labelledby="completeness-label" aria-valuetext={`${percent} percent complete`} />
      {missing.length === 0 ? (
        <p className="flex items-center gap-1.5 text-sm text-brand">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          Your profile is complete.
        </p>
      ) : (
        <div className="text-sm">
          <p className="text-muted-foreground">Still missing:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {missing.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
