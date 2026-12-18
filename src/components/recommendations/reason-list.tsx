import { Handshake, Sparkles, Star, Users, type LucideIcon } from "lucide-react";

import { type Tone, TONE_CLASSES } from "@/components/brand/icon-chip";
import { cn } from "@/lib/utils";

/** Icon and tone for a reason, from its wording (UI.md "Brand"); the text itself is unchanged. */
function reasonStyle(reason: string): { icon: LucideIcon; tone: Tone } {
  if (/offer|look for|looking for/i.test(reason)) return { icon: Handshake, tone: "green" };
  if (/group/i.test(reason)) return { icon: Users, tone: "violet" };
  if (/organi[sz]er|featured/i.test(reason)) return { icon: Star, tone: "violet" };
  return { icon: Sparkles, tone: "blue" };
}

/** The plain-words reasons a person matches (or a note when there are none). */
export function ReasonList({ name, reasons, featured = false }: { name: string; reasons: readonly string[]; featured?: boolean }) {
  if (reasons.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {featured
          ? "Suggested by the event organizers."
          : "No shared interests or offers right now. Their profile or yours may have changed since you saved them."}
      </p>
    );
  }
  return (
    <ul aria-label={`Why ${name} matches`} className="flex flex-wrap gap-1.5 text-sm">
      {reasons.map((reason) => {
        const { icon: Icon, tone } = reasonStyle(reason);
        return (
          <li
            key={reason}
            className={cn("inline-flex items-start gap-1.5 rounded-md px-2 py-1 text-xs font-semibold [&_svg]:mt-px [&_svg]:size-3.5 [&_svg]:shrink-0", TONE_CLASSES[tone])}
          >
            <Icon aria-hidden="true" />
            <span>{reason}</span>
          </li>
        );
      })}
    </ul>
  );
}
