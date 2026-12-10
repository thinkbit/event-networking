"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { removePhoto, uploadPhoto, type PhotoFormState } from "@/app/(app)/profile/actions";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ACTIONS } from "@/config/copy";
import { initials } from "@/lib/format";
import { checkPhotoSelection } from "@/lib/domain/profile-input";

const initialState: PhotoFormState = {};

type PhotoFormProps = {
  attendeeId: string;
  /** Display name, for the initials shown when there is no photo. */
  name: string;
  /** Signed URL of the saved photo, or null. */
  currentPhotoUrl: string | null;
};

/**
 * Upload (or replace / remove) the profile photo: PNG, JPG or WebP up to 2 MB. Shows a preview of
 * the chosen file before it is sent, a busy state while it uploads, and a plain-language error.
 * The server still checks the real file content; the checks here only save a round trip.
 */
export function PhotoForm({ attendeeId, name, currentPhotoUrl }: PhotoFormProps) {
  const [uploadState, uploadAction, uploading] = useActionState(uploadPhoto, initialState);
  const [removeState, removeAction, removing] = useActionState(removePhoto, initialState);
  const [selected, setSelected] = useState<{ url: string; fileName: string } | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  // Release the preview's object URL when it is replaced and when the form goes away.
  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  // After a successful upload the form resets and the saved photo takes over from the preview.
  const [handled, setHandled] = useState(uploadState);
  if (handled !== uploadState) {
    setHandled(uploadState);
    if (uploadState.ok) {
      setSelected(null);
      setSelectionError(null);
    }
  }

  const onChoose = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    const file = event.target.files?.[0];
    if (!file) {
      setSelected(null);
      setSelectionError(null);
      return;
    }
    const problem = checkPhotoSelection(file);
    setSelectionError(problem);
    if (problem) {
      setSelected(null);
      return;
    }
    urlRef.current = URL.createObjectURL(file);
    setSelected({ url: urlRef.current, fileName: file.name });
  };

  const error = selectionError ?? uploadState.error ?? removeState.error;
  const shownUrl = selected?.url ?? currentPhotoUrl;
  const hasPhoto = currentPhotoUrl !== null;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <Avatar className="size-24 text-2xl">
          {shownUrl && (
            <AvatarImage
              src={shownUrl}
              alt={selected ? `Preview of ${selected.fileName}` : `Photo of ${name}`}
            />
          )}
          <AvatarFallback role="img" aria-label={`No photo yet for ${name}`}>
            {initials(name)}
          </AvatarFallback>
        </Avatar>
        <p className="text-sm text-muted-foreground">
          {selected
            ? "This is a preview. Press Upload photo to save it."
            : hasPhoto
              ? "Your current photo."
              : "No photo yet. People see your initials until you add one."}
        </p>
      </div>

      <form action={uploadAction} className="space-y-2" aria-busy={uploading}>
        <input type="hidden" name="attendeeId" value={attendeeId} />
        <Field
          id="photo-file"
          label={hasPhoto ? "Replace photo" : "Choose a photo"}
          error={error}
          errorId="photo-error"
          hint="PNG, JPG or WebP, up to 2 MB. Only people in this event can see it."
        >
          <Input
            name="photo"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            required
            disabled={uploading}
            onChange={onChoose}
          />
        </Field>
        <SubmitButton pending={uploading} pendingLabel="Uploading…" disabled={selectionError !== null}>
          Upload photo
        </SubmitButton>
      </form>

      {hasPhoto && (
        <form action={removeAction}>
          <input type="hidden" name="attendeeId" value={attendeeId} />
          <Button type="submit" variant="ghost" size="sm" disabled={removing || uploading}>
            {removing ? ACTIONS.removing : "Remove photo"}
          </Button>
        </form>
      )}

      {uploading && <p className="text-sm text-muted-foreground">Uploading your photo…</p>}
      <FormMessage
        success={
          !error && !uploading && uploadState.ok
            ? "Photo updated."
            : !error && !removing && removeState.ok
              ? "Photo removed."
              : null
        }
      />
    </div>
  );
}
