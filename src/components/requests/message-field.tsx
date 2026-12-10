"use client";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { messageCharsLeft, REQUEST_MESSAGE_MAX } from "@/lib/domain/meeting-requests";
import { cn } from "@/lib/utils";

/** Optional message with a live "characters left" counter (limit 300, same as the database). */
export function MessageField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const left = messageCharsLeft(value);
  const tooLong = left < 0;

  return (
    <div className="space-y-2">
      <Label htmlFor="request-message">Message (optional)</Label>
      <Textarea
        id="request-message"
        name="message"
        rows={4}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-describedby="request-message-count"
        aria-invalid={tooLong}
      />
      <p id="request-message-count" className={cn("text-xs", tooLong ? "text-destructive" : "text-muted-foreground")}>
        {tooLong ? `${-left} characters over the ${REQUEST_MESSAGE_MAX} limit` : `${left} of ${REQUEST_MESSAGE_MAX} characters left`}
      </p>
    </div>
  );
}
