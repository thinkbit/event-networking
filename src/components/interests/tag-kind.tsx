import { Gift, Lightbulb, Search, type LucideIcon } from "lucide-react";

import type { TagKind } from "@/lib/supabase/types";
import { cn } from "@/lib/utils";

/**
 * One icon per kind of tag (NET-03-4), so interest, offer and looking for differ by shape and
 * words, never by colour alone: a lightbulb for what you care about, a gift for what you give, a
 * magnifying glass for what you search for. Always decorative: the words next to it carry the meaning.
 */
export const TAG_KIND_ICONS: Record<TagKind, LucideIcon> = {
  interest: Lightbulb,
  offer: Gift,
  seek: Search,
};

export function TagKindIcon({ kind, className }: { kind: TagKind; className?: string }) {
  const Icon = TAG_KIND_ICONS[kind];
  return <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", className)} />;
}
