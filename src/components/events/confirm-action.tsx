"use client";

import { useRef, useState, type ComponentProps, type ReactNode } from "react";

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

type ConfirmActionProps = {
  /** The form action (usually the `formAction` of useActionState). Runs only after "confirm". */
  action: (formData: FormData) => void;
  /** Hidden inputs the action needs. */
  fields: ReactNode;
  /** The button that opens the question. */
  trigger: ReactNode;
  triggerProps?: Pick<ComponentProps<typeof Button>, "variant" | "size" | "disabled" | "className" | "aria-label">;
  title: string;
  description: string;
  confirmLabel: string;
  /** Style of the confirm button; "destructive" for things that cannot be undone. */
  confirmVariant?: ComponentProps<typeof Button>["variant"];
};

/**
 * A button that asks before it runs a server action (closing an event, a new join code, removing
 * an organizer). One accessible dialog for every such step: focus moves into it, Escape and Cancel
 * close it and put focus back on the button, and nothing is submitted until "confirm" is pressed.
 * It replaces window.confirm, which looks different on every browser and is blocked in some embedded views.
 */
export function ConfirmAction({
  action,
  fields,
  trigger,
  triggerProps,
  title,
  description,
  confirmLabel,
  confirmVariant = "default",
}: ConfirmActionProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);

  return (
    <form ref={formRef} action={action}>
      {fields}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button type="button" {...triggerProps}>
            {trigger}
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant={confirmVariant}
              onClick={() => {
                setOpen(false);
                formRef.current?.requestSubmit();
              }}
            >
              {confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
