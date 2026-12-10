"use client";

import { useState, useTransition } from "react";
import { Check, NotebookPen } from "lucide-react";

import { updateContactNote } from "@/app/(app)/contacts/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CONTACT_NOTE_MAX_LENGTH, normalizeNote } from "@/lib/domain/contacts";
import { charLength } from "@/lib/domain/profile-input";
import { cn } from "@/lib/utils";

type Props = { contactId: string; contactName: string; initialNote: string | null };

/**
 * The owner's private note on one contact. Only the person who saved the contact can read or change
 * it (RLS); this text is rendered as plain text. A failed save keeps what was typed.
 */
export function NoteEditor({ contactId, contactName, initialNote }: Props) {
  const [saved, setSaved] = useState(initialNote ?? "");
  const [draft, setDraft] = useState(initialNote ?? "");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const length = charLength(normalizeNote(draft) ?? "");
  const tooLong = length > CONTACT_NOTE_MAX_LENGTH;
  const id = `note-${contactId}`;

  function save() {
    if (tooLong || pending) return;
    setError(null);
    startTransition(async () => {
      const result = await updateContactNote({ contactId, note: draft });
      if (result.ok) {
        setSaved(result.note ?? "");
        setDraft(result.note ?? "");
        setEditing(false);
      } else {
        setError(result.error); // the draft stays, so nothing typed is lost
      }
    });
  }

  if (!editing) {
    return (
      <div className="space-y-2">
        {saved ? (
          <p className="rounded-lg bg-muted/60 p-3 text-sm break-words whitespace-pre-wrap">
            <span className="sr-only">Your private note: </span>
            {saved}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No note yet. Only you can see notes.</p>
        )}
        <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
          <NotebookPen aria-hidden="true" />
          {saved ? "Edit note" : "Add note"}
          <span className="sr-only"> for {contactName}</span>
        </Button>
      </div>
    );
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Label htmlFor={id}>
        Private note about {contactName}
      </Label>
      <Textarea
        id={id}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={3}
        className="max-h-48 resize-none"
        aria-invalid={tooLong || undefined}
        aria-describedby={`${id}-help`}
        autoFocus
      />
      <p id={`${id}-help`} className={cn("text-xs", tooLong ? "text-destructive" : "text-muted-foreground")}>
        {tooLong
          ? `${(length - CONTACT_NOTE_MAX_LENGTH).toLocaleString("en-PH")} over the limit`
          : `${length.toLocaleString("en-PH")} / ${CONTACT_NOTE_MAX_LENGTH.toLocaleString("en-PH")} · Only you can see this`}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || tooLong}>
          <Check aria-hidden="true" />
          {pending ? "Saving…" : "Save note"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            setDraft(saved);
            setError(null);
            setEditing(false);
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
