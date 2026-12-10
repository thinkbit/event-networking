"use client";

import { useActionState, useEffect, useRef } from "react";
import { Trash2 } from "lucide-react";

import {
  addOrganizer,
  changeOrganizerRole,
  removeOrganizer,
  type OrganizerFormState,
  type OrganizerRowState,
} from "@/app/(app)/organize/events/organizers/actions";
import { ConfirmAction } from "@/components/events/confirm-action";
import { NativeSelect } from "@/components/events/native-select";
import { RequiredMark } from "@/components/events/required-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ORG_ROLE_LABEL } from "@/lib/domain/events";
import type { OrgRole } from "@/lib/supabase/types";

const emptyForm: OrganizerFormState = {};
const emptyRow: OrganizerRowState = {};

/** Adds an existing account as an organizer of the org. */
export function AddOrganizerForm({ orgId, roles }: { orgId: string; roles: OrgRole[] }) {
  const [state, formAction, pending] = useActionState(addOrganizer, emptyForm);
  const formRef = useRef<HTMLFormElement>(null);
  const errors = state.errors ?? {};

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="orgId" value={orgId} />
      <div className="space-y-1.5">
        <Label htmlFor="organizer-email">
          Email <RequiredMark />
        </Label>
        <Input
          id="organizer-email"
          name="email"
          type="email"
          autoComplete="off"
          required
          placeholder="name@example.com"
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? "organizer-email-error" : "organizer-email-hint"}
        />
        <p id="organizer-email-hint" className="text-xs text-muted-foreground">
          They need to have signed in to this app once.
        </p>
        {errors.email && (
          <p id="organizer-email-error" className="text-sm text-destructive">
            {errors.email}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="organizer-role">
          Role <RequiredMark />
        </Label>
        <NativeSelect
          id="organizer-role"
          name="role"
          defaultValue={roles.includes("staff") ? "staff" : roles[0]}
          aria-invalid={errors.role ? true : undefined}
          aria-describedby={errors.role ? "organizer-role-error" : "organizer-role-hint"}
        >
          {roles.map((role) => (
            <option key={role} value={role}>
              {ORG_ROLE_LABEL[role]}
            </option>
          ))}
        </NativeSelect>
        <p id="organizer-role-hint" className="text-xs text-muted-foreground">
          What each role can do is listed under Roles.
        </p>
        {errors.role && (
          <p id="organizer-role-error" className="text-sm text-destructive">
            {errors.role}
          </p>
        )}
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="text-sm text-muted-foreground">
          Organizer added.
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full sm:w-auto">
        {pending ? "Adding…" : "Add organizer"}
      </Button>
    </form>
  );
}

/** Change role / remove controls for one organizer row. */
export function OrganizerRowActions({
  roleId,
  name,
  role,
  roles,
}: {
  roleId: string;
  name: string;
  role: OrgRole;
  /** Roles the signed-in user may hand out; empty = no controls. */
  roles: OrgRole[];
}) {
  const [changeState, changeAction, changing] = useActionState(changeOrganizerRole, emptyRow);
  const [removeState, removeAction, removing] = useActionState(removeOrganizer, emptyRow);
  const error = removeState.error ?? changeState.error;
  const selectId = `role-${roleId}`;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <form action={changeAction} className="flex items-end gap-2">
          <input type="hidden" name="roleId" value={roleId} />
          <div className="space-y-1">
            <Label htmlFor={selectId} className="sr-only">
              Role of {name}
            </Label>
            <NativeSelect id={selectId} name="role" defaultValue={role} className="w-32">
              {roles.map((r) => (
                <option key={r} value={r}>
                  {ORG_ROLE_LABEL[r]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button type="submit" variant="outline" size="sm" disabled={changing}>
            {changing ? "Saving…" : "Save role"}
            <span className="sr-only"> for {name}</span>
          </Button>
        </form>
        <ConfirmAction
          action={removeAction}
          fields={<input type="hidden" name="roleId" value={roleId} />}
          trigger={
            <>
              <Trash2 aria-hidden="true" className="size-4" />
              <span className="hidden sm:inline">Remove</span>
            </>
          }
          triggerProps={{ variant: "ghost", size: "sm", disabled: removing, "aria-label": `Remove ${name}` }}
          title={`Remove ${name}?`}
          description={`${name} can no longer open this organization's events. You can add them again later.`}
          confirmLabel="Remove organizer"
          confirmVariant="destructive"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
