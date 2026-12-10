"use client";

import { useTransition } from "react";
import { Bookmark, BookmarkMinus, EyeOff } from "lucide-react";
import { toast } from "sonner";

import { updateRecommendation } from "@/app/(app)/recommendations/actions";
import { Button } from "@/components/ui/button";

type Props = {
  eventId: string;
  personId: string;
  personName: string;
  /** "recommended": Save and Skip. "saved": Unsave. */
  mode: "recommended" | "saved";
};

/** Save / Skip / Unsave buttons of one person. Sits above the card's click-through link. */
export function RecommendationActions({ eventId, personId, personName, mode }: Props) {
  const [pending, startTransition] = useTransition();

  function run(action: "save" | "skip" | "unsave") {
    startTransition(async () => {
      const result = await updateRecommendation({ eventId, otherId: personId, action });
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    });
  }

  return (
    <div className="flex flex-wrap gap-2">
      {mode === "recommended" ? (
        <>
          <Button type="button" size="sm" disabled={pending} onClick={() => run("save")} aria-label={`Save ${personName}`}>
            <Bookmark aria-hidden="true" />
            Save
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run("skip")} aria-label={`Skip ${personName}`}>
            <EyeOff aria-hidden="true" />
            Skip
          </Button>
        </>
      ) : (
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run("unsave")} aria-label={`Unsave ${personName}`}>
          <BookmarkMinus aria-hidden="true" />
          Unsave
        </Button>
      )}
    </div>
  );
}
