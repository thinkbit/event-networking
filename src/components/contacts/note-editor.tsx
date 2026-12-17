"use client";

import { useEffect, useRef, useState, useTransition } from "react";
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
 *
 * Keyboard and screen readers (NET-07-4): after Save or Cancel focus goes back to the Add/Edit note
 * button (the form it was in is gone), and a polite status region, kept in place in both modes so
 * its change is read out, says "Note saved.".
 */
export function NoteEditor({ contactId, contactName, initialNote }: Props) {
  const [saved, setSaved] = useState(initialNote ?? "");
  const [draft, setDraft] = useState(initialNote ?? "");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [pending, startTransition] = useTransition();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (!editing && returnFocus.current) {
      returnFocus.current = false;
      toggleRef.current?.focus();
    }
  }, [editing]);

  function open() {
    setStatus("");
    setEditing(true);
  }

  function close() {
    returnFocus.current = true;
    setEditing(false);
  }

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
        setStatus("Note saved.");
        close();
      } else {
        setError(result.error); // the draft stays, so nothing typed is lost
      }
    });
  }

  const label = saved ? "Edit note" : "Add note";

  return (
    <div className="space-y-2">
      {editing ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Label htmlFor={id}>Private note about {contactName}</Label>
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
              ? `${(length - CONTACT_NOTE_MAX_LENGTH).toLocaleString("en-PH")} characters over the limit of ${CONTACT_NOTE_MAX_LENGTH.toLocaleString("en-PH")}`
              : `${length.toLocaleString("en-PH")} / ${CONTACT_NOTE_MAX_LENGTH.toLocaleString("en-PH")} characters · Only you can see this`}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" className="h-11 sm:h-8" disabled={pending || tooLong}>
              <Check aria-hidden="true" />
              {pending ? "Saving…" : "Save note"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-11 sm:h-8"
              disabled={pending}
              onClick={() => {
                setDraft(saved);
                setError(null);
                close();
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          {saved ? (
            <p className="rounded-lg bg-muted/60 p-3 text-sm break-words whitespace-pre-wrap">
              <span className="sr-only">Your private note: </span>
              {saved}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">No note yet. Only you can see notes.</p>
          )}
          <Button
            ref={toggleRef}
            type="button"
            variant="outline"
            size="sm"
            className="h-11 sm:h-8"
            onClick={open}
            aria-label={`${label} for ${contactName}`}
          >
            <NotebookPen aria-hidden="true" />
            {label}
          </Button>
        </>
      )}
      <p data-slot="note-status" role="status" className="sr-only">
        {status}
      </p>
    </div>
  );
}
