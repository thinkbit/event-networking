import { Children, cloneElement, isValidElement } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type FieldProps = {
  /** Id of the control. The label points at it. */
  id: string;
  label: React.ReactNode;
  /** Short help under the control ("PNG, JPG or WebP, up to 2 MB"). */
  hint?: React.ReactNode;
  /** Validation message. Sets aria-invalid on the control and is announced when it appears. */
  error?: string | null;
  /** Id of the error paragraph when something else (a test, a script) points at it. Default `<id>-error`. */
  errorId?: string;
  /** Adds "(optional)" to the label. Fields are required unless they say so. */
  optional?: boolean;
  /** Hide the label visually (a search box beside a button); screen readers still read it. */
  hideLabel?: boolean;
  className?: string;
  /** Exactly one control: <Input>, <Textarea>, <NativeSelect>. Field gives it the id and the aria links. */
  children: React.ReactElement<{ id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }>;
};

/**
 * Label + control + hint + error, wired together (for/id, aria-describedby, aria-invalid). Every form
 * field in the app uses it, so spacing and error styling are the same everywhere.
 */
export function Field({ id, label, hint, error, errorId: errorIdProp, optional, hideLabel, className, children }: FieldProps) {
  const child = Children.only(children);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? (errorIdProp ?? `${id}-error`) : undefined;
  const describedBy = [child.props["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className={hideLabel ? "sr-only" : undefined}>
        {label}
        {optional && (
          <>
            {" "}
            <span className="font-normal text-muted-foreground">(optional)</span>
          </>
        )}
      </Label>
      {isValidElement(child)
        ? cloneElement(child, { id, "aria-invalid": error ? true : child.props["aria-invalid"], "aria-describedby": describedBy })
        : child}
      {hint && (
        <div id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </div>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The answer of a form action, beside its submit button. The live region is always in the page, so a
 * screen reader announces the message when it appears. Errors are red text, success is green text.
 */
export function FormMessage({ error, success, className }: { error?: string | null; success?: string | null; className?: string }) {
  return (
    <div aria-live="polite" className={cn("min-w-0 text-sm empty:hidden", className)}>
      {error ? <p className="text-destructive">{error}</p> : null}
      {!error && success ? <p className="text-success">{success}</p> : null}
    </div>
  );
}

/** Submit button + the form's answer: the last row of every form. */
export function FormActions({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("flex flex-wrap items-center gap-3", className)}>{children}</div>;
}

type SubmitButtonProps = Omit<React.ComponentProps<typeof Button>, "type"> & {
  pending?: boolean;
  /** Shown while pending ("Saving…"). Defaults to the normal label. */
  pendingLabel?: string;
};

/** The submit button of a form: full width on a phone, shows a spinner and a "…ing" label while it works. */
export function SubmitButton({ pending = false, pendingLabel, disabled, className, children, ...props }: SubmitButtonProps) {
  return (
    <Button type="submit" disabled={pending || disabled} className={cn("w-full sm:w-auto", className)} {...props}>
      {pending && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
      {pending ? (pendingLabel ?? children) : children}
    </Button>
  );
}
