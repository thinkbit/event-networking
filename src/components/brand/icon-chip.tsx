import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** The five accent tones (UI.md "Brand"): tint background, darker ink for the icon or text. */
export type Tone = "blue" | "green" | "violet" | "neutral" | "danger";

export const TONE_CLASSES: Record<Tone, string> = {
  blue: "bg-brand-tint text-brand-ink",
  green: "bg-accent-green-tint text-accent-green-ink",
  violet: "bg-accent-violet-tint text-accent-violet-ink",
  neutral: "bg-neutral-tint text-neutral-ink",
  danger: "bg-danger-tint text-danger-ink",
};

/** A tinted rounded square holding one icon. Decorative: the text beside it carries the meaning. */
export function IconChip({
  icon: Icon,
  tone = "blue",
  size = "md",
  className,
}: {
  icon: LucideIcon;
  tone?: Tone;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        size === "sm" && "size-7 rounded-md [&_svg]:size-3.5",
        size === "md" && "size-9 rounded-lg [&_svg]:size-4.5",
        size === "lg" && "size-11 rounded-xl [&_svg]:size-5",
        TONE_CLASSES[tone],
        className,
      )}
    >
      <Icon />
    </span>
  );
}
