"use client";

import { Field } from "@/components/forms/form";
import { Textarea } from "@/components/ui/textarea";
import { messageCharsLeft, REQUEST_MESSAGE_MAX } from "@/lib/domain/meeting-requests";

/** Optional message with a "characters left" counter under it (limit 300, same as the database). */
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
    <Field
      id="request-message"
      label="Message"
      optional
      hint={
        <span className={tooLong ? "font-medium text-destructive" : undefined}>
          {tooLong ? `${-left} characters over the ${REQUEST_MESSAGE_MAX} limit` : `${left} of ${REQUEST_MESSAGE_MAX} characters left`}
        </span>
      }
    >
      <Textarea
        name="message"
        rows={3}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-invalid={tooLong}
      />
    </Field>
  );
}
