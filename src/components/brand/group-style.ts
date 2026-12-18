import { Award, Mic, ShoppingBag, Store, Users, type LucideIcon } from "lucide-react";

import type { Tone } from "@/components/brand/icon-chip";

/**
 * Icon and tone for an attendee group, from its name (UI.md "Brand"). Organizers name groups
 * freely, so this only recognises the common ones; anything else gets the people icon.
 */
export function groupStyle(name: string): { icon: LucideIcon; tone: Tone } {
  if (/buy|procure|visitor/i.test(name)) return { icon: ShoppingBag, tone: "blue" };
  if (/sell|exhibit|vendor|supplier/i.test(name)) return { icon: Store, tone: "green" };
  if (/sponsor|partner/i.test(name)) return { icon: Award, tone: "violet" };
  if (/speak|panel|host/i.test(name)) return { icon: Mic, tone: "violet" };
  return { icon: Users, tone: "neutral" };
}
