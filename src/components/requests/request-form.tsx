"use client";

import { Send } from "lucide-react";

import { sendRequest } from "@/app/(app)/requests/actions";
import { SlotForm } from "@/components/requests/slot-form";
import type { SlotDay } from "@/lib/domain/meeting-requests";

/**
 * "Request a meeting": pick one free slot and add an optional message of up to 300 characters.
 * Shown inside the request dialog on /requests. The server action validates again; the database
 * decides whether the request is allowed.
 */
export function RequestForm({
  toAttendeeId,
  toName,
  days,
  cancel,
}: {
  toAttendeeId: string;
  toName: string;
  days: SlotDay[];
  cancel?: React.ReactNode;
}) {
  return (
    <SlotForm
      layout="dialog"
      serverAction={sendRequest}
      hiddenFields={{ toAttendeeId }}
      days={days}
      legend="Pick a time that is free for both of you"
      placeholder={`Say hello and why you would like to meet ${toName}.`}
      submitLabel="Send request"
      submitAriaLabel={`Send request to ${toName}`}
      pickPrompt="Pick a time to send the request."
      icon={Send}
      cancel={cancel}
    />
  );
}
