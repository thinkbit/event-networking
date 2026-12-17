"use client";

import { useActionState } from "react";
import { UserPlus } from "lucide-react";

import { saveContactByCode, type SaveContactState } from "@/app/(app)/contacts/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Enter or paste a badge code (or the link on a badge QR). When the page was opened from a scanned
 * QR the code is already filled in; nothing is saved until the button is pressed.
 */
export function AddContactForm({ defaultCode }: { defaultCode: string }) {
  const [state, action, pending] = useActionState<SaveContactState, FormData>(saveContactByCode, {});

  return (
    <form action={action} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="badge-code">Badge code or link</Label>
        <Input
          id="badge-code"
          name="code"
          defaultValue={defaultCode}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          inputMode="text"
          maxLength={2000}
          required
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? "badge-code-error badge-code-help" : "badge-code-help"}
        />
        <p id="badge-code-help" className="text-xs text-muted-foreground">
          Scan their badge QR with your phone&apos;s camera, or type the 32-character code shown under it (spaces are fine).
        </p>
        {state.error && (
          <p id="badge-code-error" role="alert" className="text-sm text-destructive">
            {state.error}
          </p>
        )}
      </div>
      <Button type="submit" className="h-11 w-full sm:h-9 sm:w-auto" disabled={pending}>
        <UserPlus aria-hidden="true" />
        {pending ? "Saving…" : "Save contact"}
      </Button>
    </form>
  );
}
