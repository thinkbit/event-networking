"use client";

import { useEffect, useRef } from "react";

import { Notice } from "@/components/ui/notice";

/**
 * The "Request sent" / "Accepted" / "Meeting cancelled" banner after an action on /requests or
 * /agenda. It takes keyboard focus when it appears: the button that was used (Accept, Send request,
 * Cancel meeting) is gone after the page refreshes, so focus would otherwise fall back to the top
 * of the document and a screen reader would not say what happened.
 */
export function ResultNotice({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, [children]);

  return (
    <div ref={ref} tabIndex={-1} className="rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      <Notice variant="success">{children}</Notice>
    </div>
  );
}
