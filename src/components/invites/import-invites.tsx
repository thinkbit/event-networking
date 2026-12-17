"use client";

import { useActionState, useEffect, useRef } from "react";
import { FileUp } from "lucide-react";

import { importInvites, type ImportState } from "@/app/(app)/organize/attendees/actions";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { ACTIONS } from "@/config/copy";
import { describeImportRow, type ImportRowResult, type ImportRowStatus } from "@/lib/domain/invite-import";

const initialState: ImportState = { step: "upload" };

const STATUS_LABEL: Record<ImportRowStatus, string> = {
  add: "Will be added",
  duplicate: "Duplicate",
  invalid_email: "Invalid email",
  unknown_group: "Unknown group",
  invalid: "Other problem",
};

/**
 * The rows that will not be added, one plain sentence each ("Row 4: email is missing"). A list, not a
 * table, so it fits a 375 px screen without sideways scrolling.
 */
export function ImportProblems({ rows, hiddenRows }: { rows: ImportRowResult[]; hiddenRows: number }) {
  if (rows.length === 0) return null;
  const total = rows.length + hiddenRows;
  return (
    <section aria-labelledby="import-problems-heading" className="space-y-2">
      <h4 id="import-problems-heading" className="text-sm font-medium">
        {total === 1 ? "1 row will not be added" : `${total} rows will not be added`}
      </h4>
      <p className="text-xs text-muted-foreground">Row numbers match your spreadsheet: the header is row 1.</p>
      <ul className="divide-y rounded-lg border">
        {rows.map((row) => (
          <li key={row.line} className="space-y-1 px-3 py-2.5 text-sm">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium">{describeImportRow(row)}</span>
              <Badge variant="outline">{STATUS_LABEL[row.status]}</Badge>
            </p>
            {(row.name || row.email) && (
              <p className="text-xs break-words text-muted-foreground">{[row.name, row.email].filter(Boolean).join(" · ")}</p>
            )}
          </li>
        ))}
      </ul>
      {hiddenRows > 0 && <p className="text-xs text-muted-foreground">…and {hiddenRows} more rows with problems, not listed here.</p>}
    </section>
  );
}

/** CSV upload → validation report → confirm. Nothing is written before "Add … invites". */
export function ImportInvites({ eventId, groupNames }: { eventId: string; groupNames: string[] }) {
  const [state, formAction, pending] = useActionState(importInvites, initialState);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const step = state.step;

  // Every step replaces the form the keyboard was on, so move focus to the new step's heading
  // (or back to the file field after an error). Without this, focus falls to the page body.
  useEffect(() => {
    if (step === "review") headingRef.current?.focus();
    else if (step === "done") doneRef.current?.focus();
  }, [step]);
  useEffect(() => {
    if (step === "upload" && state.error) fileRef.current?.focus();
  }, [step, state]);

  if (state.step === "done") {
    return (
      <div className="space-y-4">
        <div ref={doneRef} tabIndex={-1} className="outline-none focus:ring-[3px] focus:ring-ring/50">
          <Notice variant="success">
            {state.added === 0
              ? "No new attendees: everyone in the file is already on the list or had a problem."
              : `Added ${state.added} ${state.added === 1 ? "attendee" : "attendees"} as invited and queued ${state.added} invite ${
                  state.added === 1 ? "email" : "emails"
                } in the outbox (nothing is sent for real).`}
            {state.skipped ? ` ${state.skipped} ${state.skipped === 1 ? "row was" : "rows were"} skipped.` : ""}
          </Notice>
        </div>
        <form action={formAction}>
          <input type="hidden" name="intent" value="reset" />
          <Button type="submit" variant="outline">
            Import another file
          </Button>
        </form>
      </div>
    );
  }

  if (state.step === "review" && state.report) {
    const { counts, rows, hiddenRows } = state.report;
    const summary: { key: ImportRowStatus; count: number }[] = (
      ["add", "duplicate", "invalid_email", "unknown_group", "invalid"] as const
    ).map((key) => ({ key, count: counts[key] }));

    return (
      <div className="space-y-4">
        <div className="space-y-1">
          <h3 ref={headingRef} tabIndex={-1} className="font-medium outline-none focus:ring-[3px] focus:ring-ring/50">
            Validation report
          </h3>
          <p className="text-sm text-muted-foreground">
            {state.fileName}: {counts.total} {counts.total === 1 ? "row" : "rows"}. Nothing is added until you confirm.
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {summary.map(({ key, count }) => (
            <div key={key} className="rounded-lg border bg-card p-3">
              <dt className="text-xs text-muted-foreground">{key === "add" ? "Rows to add" : STATUS_LABEL[key]}</dt>
              <dd className="text-xl font-semibold tabular-nums">{count}</dd>
            </div>
          ))}
        </dl>

        <ImportProblems rows={rows} hiddenRows={hiddenRows} />

        <FormMessage error={state.error} />

        <div className="flex flex-wrap gap-2">
          <form action={formAction}>
            <input type="hidden" name="intent" value="confirm" />
            <input type="hidden" name="eventId" value={eventId} />
            <input type="hidden" name="csv" value={state.csv ?? ""} />
            <input type="hidden" name="fileName" value={state.fileName ?? ""} />
            <SubmitButton pending={pending} pendingLabel={ACTIONS.adding} disabled={counts.add === 0}>
              {counts.add === 0 ? "Nothing to add" : `Add ${counts.add} ${counts.add === 1 ? "invite" : "invites"}`}
            </SubmitButton>
          </form>
          <form action={formAction}>
            <input type="hidden" name="intent" value="reset" />
            <Button type="submit" variant="outline" disabled={pending} className="w-full sm:w-auto">
              {ACTIONS.cancel}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="intent" value="preview" />
      <input type="hidden" name="eventId" value={eventId} />
      <Field
        id="invite-file"
        label="CSV file"
        error={state.error}
        hint={
          <span className="block space-y-1">
            <span className="block">
              First row: <code>name,email,company,group</code>. Name and email are required; up to 2,000 rows, 1 MB.
            </span>
            <span className="block">
              {groupNames.length > 0
                ? `Groups in this event: ${groupNames.join(", ")}. Leave group empty for none.`
                : "This event has no attendee groups yet; leave the group column empty."}
            </span>
          </span>
        }
      >
        <Input ref={fileRef} name="file" type="file" accept=".csv,text/csv" required />
      </Field>
      <SubmitButton pending={pending} pendingLabel="Checking…">
        <FileUp aria-hidden="true" />
        Check file
      </SubmitButton>
    </form>
  );
}
