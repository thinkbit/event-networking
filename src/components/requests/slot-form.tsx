"use client";

import { useActionState, useState } from "react";
import type { LucideIcon } from "lucide-react";

import { FormActions, FormMessage, SubmitButton } from "@/components/forms/form";
import { MessageField } from "@/components/requests/message-field";
import { SlotPicker } from "@/components/requests/slot-picker";
import { useSubmitLock } from "@/components/requests/submit-lock";
import { messageCharsLeft, type SlotDay } from "@/lib/domain/meeting-requests";

export type SlotFormState = { error?: string };

type SlotFormProps = {
  /** The server action: sendRequest or proposeNewTime. It validates again; the database decides. */
  serverAction: (previous: SlotFormState, formData: FormData) => Promise<SlotFormState>;
  /** Ids the action needs besides the slot and the message (`toAttendeeId`, `meetingId`). */
  hiddenFields: Record<string, string>;
  days: SlotDay[];
  legend: string;
  placeholder: string;
  /** Visible label of the submit button ("Send request"). */
  submitLabel: string;
  /** Its accessible name, which names the other person and contains the visible label. */
  submitAriaLabel: string;
  /** Shown under the times until one is picked ("Pick a time to send the request."). */
  pickPrompt: string;
  icon: LucideIcon;
  /** The Cancel control: a DialogClose in the request dialog, a link back on a page. */
  cancel?: React.ReactNode;
  /**
   * `dialog`: the times and the message scroll between a fixed header and a fixed footer, so the
   * send button stays on screen at 375 px. `page`: one column with the buttons at the end.
   */
  layout?: "dialog" | "page";
};

/**
 * "Pick a free time + optional message" (NET-06-4). Shared by "Request a meeting" (dialog on
 * /requests) and "Propose a new time" (page under /agenda), so both look and behave alike.
 */
export function SlotForm({
  serverAction,
  hiddenFields,
  days,
  legend,
  placeholder,
  submitLabel,
  submitAriaLabel,
  pickPrompt,
  icon: Icon,
  cancel,
  layout = "page",
}: SlotFormProps) {
  const [state, formAction, pending] = useActionState(serverAction, {});
  const onSubmit = useSubmitLock(pending);
  const [slotId, setSlotId] = useState("");
  const [message, setMessage] = useState("");

  const chosen = days.flatMap((day) => day.slots.map((slot) => ({ id: slot.id, text: `${day.label}, ${slot.label}` }))).find((s) => s.id === slotId);
  const blocked = slotId === "" || messageCharsLeft(message) < 0;

  const hidden = Object.entries(hiddenFields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
  const picker = <SlotPicker days={days} value={slotId} onChange={setSlotId} legend={legend} fill={layout === "dialog"} />;
  const messageField = <MessageField value={message} onChange={setMessage} placeholder={placeholder} />;

  const summary = (
    <p aria-live="polite" className="text-sm text-muted-foreground">
      {chosen ? (
        <>
          Chosen time: <span className="font-medium text-foreground">{chosen.text}</span>
        </>
      ) : (
        pickPrompt
      )}
    </p>
  );

  const submit = (
    <SubmitButton
      pending={pending}
      pendingLabel="Sending…"
      disabled={blocked}
      aria-label={pending ? `Sending: ${submitAriaLabel}` : submitAriaLabel}
      className="h-11 sm:h-9"
    >
      <Icon aria-hidden="true" />
      {submitLabel}
    </SubmitButton>
  );

  if (layout === "dialog") {
    // Header (in RequestDialog) and footer keep their height; the times take what is left and
    // scroll inside. On a very short screen (keyboard open) the middle part scrolls as a whole.
    return (
      <form action={formAction} onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        {hidden}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-4">
          {picker}
          <div className="shrink-0">{messageField}</div>
        </div>
        <div className="shrink-0 space-y-3 border-t px-6 py-4">
          {summary}
          <FormMessage error={state.error} />
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            {cancel}
            {submit}
          </div>
        </div>
      </form>
    );
  }

  return (
    <form action={formAction} onSubmit={onSubmit} className="space-y-6">
      {hidden}
      {picker}
      {messageField}
      <div className="space-y-3">
        {summary}
        <FormActions>
          {submit}
          {cancel}
          <FormMessage error={state.error} />
        </FormActions>
      </div>
    </form>
  );
}
