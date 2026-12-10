"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ACTIONS } from "@/config/copy";

type ConfirmDialogProps = {
  /** The button that opens the dialog. Pass a <Button>; it is rendered as the trigger. */
  trigger: React.ReactNode;
  /** The question: "Delete Table 6?" */
  title: string;
  /** What happens, and whether it can be undone. */
  description: React.ReactNode;
  /** Label of the confirming button: the action itself ("Delete", "Remove", "Close event"). */
  confirmLabel: string;
  pendingLabel?: string;
  pending?: boolean;
  /** Danger styling for the confirm button (Delete, Remove, Close event). */
  destructive?: boolean;
  /** Runs on confirm. Return a promise to keep the dialog open until it settles. */
  onConfirm: () => void | Promise<unknown>;
};

/**
 * "Are you sure?" for actions that destroy or cannot be undone. One dialog for the whole app (the
 * browser's window.confirm looks different on every device and cannot be styled or tested). The
 * confirm button is named after the action, Cancel leaves without doing anything.
 */
export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel,
  pendingLabel,
  pending = false,
  destructive = true,
  onConfirm,
}: ConfirmDialogProps) {
  const [open, setOpen] = useState(false);

  async function confirm() {
    await onConfirm();
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {ACTIONS.cancel}
            </Button>
          </DialogClose>
          <Button type="button" variant={destructive ? "destructive" : "default"} disabled={pending} onClick={confirm}>
            {pending ? (pendingLabel ?? confirmLabel) : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
