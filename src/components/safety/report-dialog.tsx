"use client";

import { useActionState, useState, useTransition, type FormEvent } from "react";
import { CircleCheck, Flag } from "lucide-react";

import { reportPerson, type SafetyFormState } from "@/app/(app)/directory/[id]/actions";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { REPORT_NOTE_MAX, REPORT_REASONS, REPORT_REASON_LABELS, type ReportReason } from "@/lib/domain/reports";

const initialState: SafetyFormState = {};

/** "Report" button and its form: a reason (required) and an optional note, sent to the organizers only. */
export function ReportDialog({ eventId, attendeeId, name }: { eventId: string; attendeeId: string; name: string }) {
  const [open, setOpen] = useState(false);
  // The form is remounted with a new key each time the dialog opens, so a second report starts empty.
  const [session, setSession] = useState(0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setSession((n) => n + 1);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Flag aria-hidden="true" />
          Report
        </Button>
      </DialogTrigger>
      <DialogContent>
        <ReportForm key={session} eventId={eventId} attendeeId={attendeeId} name={name} />
      </DialogContent>
    </Dialog>
  );
}

function ReportForm({ eventId, attendeeId, name }: { eventId: string; attendeeId: string; name: string }) {
  const [state, formAction] = useActionState(reportPerson, initialState);
  const [pending, startTransition] = useTransition();
  // The form posts through onSubmit rather than action={...}: React resets a form after an action
  // finishes, which would un-check the chosen reason when the server answers with an error.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }
  // Controlled: React resets uncontrolled fields after a form action, which would wipe the choice on an error.
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");

  if (state.ok) {
    return (
      <div className="grid gap-4">
        <DialogHeader>
          <DialogTitle>Report sent</DialogTitle>
          <DialogDescription>
            Thank you. The event organizers will review it. {name} is not told that you reported them.
          </DialogDescription>
        </DialogHeader>
        <p role="status" className="flex items-center gap-2 text-sm">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-brand" />
          If you do not want to see or hear from {name}, you can also block them.
        </p>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button">Done</Button>
          </DialogClose>
        </DialogFooter>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="attendeeId" value={attendeeId} />
      <DialogHeader>
        <DialogTitle>Report {name}</DialogTitle>
        <DialogDescription>
          Only the event organizers see your report. {name} is not told that you reported them.
        </DialogDescription>
      </DialogHeader>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Why are you reporting this profile?</legend>
        {REPORT_REASONS.map((option) => (
          <label
            key={option}
            className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[:checked]:border-brand has-[:checked]:bg-accent has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50"
          >
            <input
              type="radio"
              name="reason"
              value={option}
              checked={reason === option}
              onChange={() => setReason(option)}
              required
              className="mt-1 accent-(--brand)"
            />
            <span className="space-y-0.5">
              <span className="block text-sm font-medium">{REPORT_REASON_LABELS[option].label}</span>
              <span className="block text-xs text-muted-foreground">{REPORT_REASON_LABELS[option].description}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="grid gap-1.5">
        <Label htmlFor="report-note">Note for the organizers (optional)</Label>
        <Textarea
          id="report-note"
          name="note"
          rows={3}
          maxLength={REPORT_NOTE_MAX}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          aria-describedby="report-note-count"
          className="max-w-full"
        />
        <p id="report-note-count" className="text-xs text-muted-foreground">
          {note.length} of {REPORT_NOTE_MAX} characters
        </p>
      </div>

      <div aria-live="polite" className="text-sm text-destructive">
        {state.error}
      </div>

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send report"}
        </Button>
      </DialogFooter>
    </form>
  );
}
