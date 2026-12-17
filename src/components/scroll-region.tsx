import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type ScrollRegionProps = {
  /** Names the region for screen readers ("Meetings of this event"). */
  label: string;
  children: ReactNode;
  className?: string;
};

/**
 * The card that wide tables scroll inside (NET-08-4). One component for every organizer table so they
 * behave alike:
 * - the card scrolls sideways, the page never does (`overflow-x-auto`);
 * - it is `relative`, so hidden (sr-only, absolutely positioned) text inside rows cannot escape the
 *   scroll box and widen the page on a phone;
 * - it is a labelled region that takes keyboard focus (`tabIndex=0`), so people who cannot use a
 *   mouse can scroll it with the arrow keys; the focus ring is visible.
 */
export function ScrollRegion({ label, children, className }: ScrollRegionProps) {
  return (
    <div
      className={cn(
        "relative overflow-x-auto rounded-xl border bg-card outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        className,
      )}
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      {children}
    </div>
  );
}
