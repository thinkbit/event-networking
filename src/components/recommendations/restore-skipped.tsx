"use client";

import { useTransition } from "react";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";

import { restoreSkipped } from "@/app/(app)/recommendations/actions";
import { TOUCH_TARGET } from "@/components/recommendations/styles";
import { Button } from "@/components/ui/button";

/** "Show skipped people again": brings back everyone the attendee skipped in this event. */
export function RestoreSkipped({ eventId, count }: { eventId: string; count: number }) {
  const [pending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="outline"
      className={TOUCH_TARGET}
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await restoreSkipped({ eventId });
          if (result.ok) toast.success(result.message);
          else toast.error(result.message);
        })
      }
    >
      <Undo2 aria-hidden="true" />
      Show {count === 1 ? "the 1 skipped person" : `the ${count} skipped people`} again
    </Button>
  );
}
