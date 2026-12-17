"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ACTIONS } from "@/config/copy";

/** Id of the /requests page title: focus goes back there when the dialog closes. */
export const REQUESTS_TITLE_ID = "requests-title";

/**
 * The request dialog (NET-06-4): `/requests?to=<attendee id>` (the Request meeting button on a
 * profile or a saved person) opens it over the Inbox and Sent lists.
 *
 * - Fits a 375 px screen: the header and the footer stay put, the times scroll inside (see
 *   SlotForm's `dialog` layout); it is never taller than the screen.
 * - On open, focus goes to the dialog itself, so a screen reader reads its title and description
 *   first and no time looks pre-selected; Tab then reaches the times (arrow keys move between them).
 * - Escape, the Close button or Cancel close it; the address goes back to `/requests` and focus
 *   moves to the page title, so keyboard users are not dropped at the top of the document.
 * - Focus stays inside while it is open (Radix).
 */
export function RequestDialog({
  title,
  description,
  children,
}: {
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const content = useRef<HTMLDivElement>(null);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) router.replace("/requests", { scroll: false });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={content}
        className="flex flex-col gap-0 overflow-hidden p-0 outline-none sm:max-w-xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          content.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(REQUESTS_TITLE_ID)?.focus();
        }}
      >
        <DialogHeader className="shrink-0 border-b px-6 pt-6 pb-4 pr-12">
          <DialogTitle className="leading-snug break-words">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** Cancel in the request dialog's footer: closes it without sending anything. */
export function RequestDialogCancel() {
  return (
    <DialogClose asChild>
      <Button type="button" variant="outline" className="h-11 w-full sm:h-9 sm:w-auto">
        {ACTIONS.cancel}
      </Button>
    </DialogClose>
  );
}

/** Body + footer of the dialog when there is nothing to pick (person unavailable, no free time). */
export function RequestDialogMessage({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>
      <div className="grid shrink-0 auto-cols-fr grid-flow-col gap-2 border-t px-6 py-4 sm:flex sm:justify-end">
        <DialogClose asChild>
          <Button type="button" variant="outline" className="h-11 w-full sm:h-9 sm:w-auto">
            {ACTIONS.close}
          </Button>
        </DialogClose>
        {action}
      </div>
    </>
  );
}
