"use client";

import { useRef, useTransition } from "react";
import { Bookmark, BookmarkMinus, EyeOff } from "lucide-react";
import { toast } from "sonner";

import { updateRecommendation } from "@/app/(app)/recommendations/actions";
import { PAGE_TITLE_ID, TOUCH_TARGET } from "@/components/recommendations/styles";
import { Button } from "@/components/ui/button";

/** How long the Undo button of a skip stays on screen. */
export const UNDO_SKIP_MS = 5000;

type Props = {
  eventId: string;
  personId: string;
  personName: string;
  /** "recommended": Save and Skip. "saved": Unsave. */
  mode: "recommended" | "saved";
};

/**
 * After a card leaves the list its buttons vanish with it, and keyboard and screen reader users would
 * land on the page body. Wait for the card to be gone, then focus the profile link of the next card
 * (or the previous one), or the page title when the list is now empty.
 */
function focusNeighbourAfterRemoval(item: HTMLElement | null) {
  if (!item) return;
  const profileLink = (el: Element | null) => el?.querySelector<HTMLAnchorElement>("a[href^='/directory/']") ?? null;
  const href = (profileLink(item.nextElementSibling) ?? profileLink(item.previousElementSibling))?.getAttribute("href");
  let frames = 0;
  const wait = () => {
    if (item.isConnected) {
      if (frames++ < 120) requestAnimationFrame(wait); // about 2 seconds, then leave focus alone
      return;
    }
    const next = href ? document.querySelector<HTMLElement>(`a[href="${href}"]`) : null;
    (next ?? document.getElementById(PAGE_TITLE_ID))?.focus();
  };
  requestAnimationFrame(wait);
}

/** Save / Skip / Unsave buttons of one person. Skip can be undone for 5 seconds from a toast. */
export function RecommendationActions({ eventId, personId, personName, mode }: Props) {
  const [pending, startTransition] = useTransition();
  const root = useRef<HTMLDivElement>(null);

  function run(action: "save" | "skip" | "unsave") {
    const item = root.current?.closest("li") ?? null;
    startTransition(async () => {
      const result = await updateRecommendation({ eventId, otherId: personId, action });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      focusNeighbourAfterRemoval(item);
      if (action !== "skip") {
        toast.success(result.message);
        return;
      }
      toast(`Skipped ${personName}`, {
        duration: UNDO_SKIP_MS,
        action: {
          label: "Undo",
          // A closure on purpose: the card is already gone when this runs, so nothing here may depend on it.
          onClick: () => {
            void updateRecommendation({ eventId, otherId: personId, action: "unskip" }).then((undone) =>
              undone.ok ? toast.success(`${personName} is back in your recommendations.`) : toast.error(undone.message),
            );
          },
        },
      });
    });
  }

  return (
    <div ref={root} className="flex flex-wrap gap-2">
      {mode === "recommended" ? (
        <>
          <Button type="button" size="sm" className={TOUCH_TARGET} disabled={pending} onClick={() => run("save")} aria-label={`Save ${personName}`}>
            <Bookmark aria-hidden="true" />
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={TOUCH_TARGET}
            disabled={pending}
            onClick={() => run("skip")}
            aria-label={`Skip ${personName}`}
          >
            <EyeOff aria-hidden="true" />
            Skip
          </Button>
        </>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={TOUCH_TARGET}
          disabled={pending}
          onClick={() => run("unsave")}
          aria-label={`Unsave ${personName}`}
        >
          <BookmarkMinus aria-hidden="true" />
          Unsave
        </Button>
      )}
    </div>
  );
}
