import { createElement } from "react";
import {
  Briefcase,
  Building2,
  Cloud,
  Cpu,
  CreditCard,
  Factory,
  GraduationCap,
  Landmark,
  Leaf,
  type LucideIcon,
  Rocket,
  ShoppingBag,
  Truck,
} from "lucide-react";

import { avatarSeed } from "@/components/brand/illustrated-avatar";
import { type Tone, TONE_CLASSES } from "@/components/brand/icon-chip";
import { cn } from "@/lib/utils";

/*
 * Company logo stand-in (UI.md "Brand"): a small tinted tile with an icon that fits the name when
 * a keyword matches (bank, cloud, school…), otherwise one picked steadily from the name. It is not
 * the company's real logo, so it is decorative; the name beside it is the information.
 */
const KEYWORDS: [RegExp, LucideIcon][] = [
  [/pay|bank|finance|capital|fund/i, CreditCard],
  [/cloud|data|soft|tech|digital|ai\b|cyber/i, Cloud],
  [/universit|school|college|academy|institute/i, GraduationCap],
  [/logistic|freight|transport|shipping/i, Truck],
  [/retail|store|shop|mart|commerce/i, ShoppingBag],
  [/govern|city|department|agency|council/i, Landmark],
  [/manufactur|industr|steel|plant/i, Factory],
  [/agri|farm|food|green|energy/i, Leaf],
  [/semi|chip|electronic|device/i, Cpu],
  [/venture|startup|labs?\b/i, Rocket],
];
const FALLBACK: LucideIcon[] = [Building2, Briefcase, Rocket, Landmark, Cloud, Leaf];
const TONES: Tone[] = ["blue", "violet", "green", "neutral"];

export function companyIcon(name: string): LucideIcon {
  return KEYWORDS.find(([re]) => re.test(name))?.[1] ?? FALLBACK[avatarSeed(name) % FALLBACK.length];
}

export function CompanyLogo({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-md [&_svg]:size-3",
        TONE_CLASSES[TONES[avatarSeed(name) % TONES.length]],
        className,
      )}
    >
      {createElement(companyIcon(name))}
    </span>
  );
}

/** Logo tile plus the company name. */
export function CompanyBadge({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <CompanyLogo name={name} />
      <span className="truncate">{name}</span>
    </span>
  );
}
