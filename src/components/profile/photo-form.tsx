"use client";

import { useActionState, useState } from "react";

import { removePhoto, uploadPhoto, type PhotoFormState } from "@/app/(app)/profile/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PHOTO_MAX_BYTES } from "@/lib/domain/profile-input";

const initialState: PhotoFormState = {};

/** Upload (or replace / remove) the profile photo: PNG, JPG or WebP up to 2 MB. */
export function PhotoForm({ attendeeId, hasPhoto }: { attendeeId: string; hasPhoto: boolean }) {
  const [uploadState, uploadAction, uploading] = useActionState(uploadPhoto, initialState);
  const [removeState, removeAction, removing] = useActionState(removePhoto, initialState);
  const [tooBig, setTooBig] = useState(false);

  const error = tooBig ? "The photo is larger than 2 MB. Choose a smaller one." : (uploadState.error ?? removeState.error);

  return (
    <div className="space-y-3">
      <form action={uploadAction} className="space-y-2">
        <input type="hidden" name="attendeeId" value={attendeeId} />
        <Label htmlFor="photo-file">{hasPhoto ? "Replace photo" : "Upload a photo"}</Label>
        <Input
          id="photo-file"
          name="photo"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          required
          aria-describedby="photo-hint"
          onChange={(event) => setTooBig((event.target.files?.[0]?.size ?? 0) > PHOTO_MAX_BYTES)}
        />
        <p id="photo-hint" className="text-xs text-muted-foreground">
          PNG, JPG or WebP, up to 2 MB. Only people in this event can see it.
        </p>
        <Button type="submit" disabled={uploading || tooBig}>
          {uploading ? "Uploading…" : "Upload photo"}
        </Button>
      </form>

      {hasPhoto && (
        <form action={removeAction}>
          <input type="hidden" name="attendeeId" value={attendeeId} />
          <Button type="submit" variant="ghost" size="sm" disabled={removing}>
            {removing ? "Removing…" : "Remove photo"}
          </Button>
        </form>
      )}

      <div aria-live="polite" className="text-sm">
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {!error && uploadState.ok && !uploading && <p className="text-brand">Photo updated.</p>}
        {!error && removeState.ok && !removing && <p className="text-brand">Photo removed.</p>}
      </div>
    </div>
  );
}
