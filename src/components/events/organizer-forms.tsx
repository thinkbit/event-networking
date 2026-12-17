"use client";

import { useActionState, useEffect, useRef, useTransition } from "react";
import { Trash2 } from "lucide-react";

import {
  addOrganizer,
  changeOrganizerRole,
  removeOrganizer,
  type OrganizerFormState,
  type OrganizerRowState,
} from "@/app/(app)/organize/events/organizers/actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field, FormActions, FormMessage, SubmitButton } from "@/components/forms/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ACTIONS } from "@/config/copy";
import { RequiredMark } from "@/components/events/required-mark";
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
      <Field id="organizer-email" label={<>Email <RequiredMark /></>} error={errors.email} hint="They need to have signed in to this app once.">
        <Input name="email" type="email" autoComplete="off" required placeholder="name@example.com" />
      </Field>
      <Field
        id="organizer-role"
        label={<>Role <RequiredMark /></>}
        error={errors.role}
        hint="What each role can do is listed under Roles."
      >
        <NativeSelect name="role" defaultValue={roles.includes("staff") ? "staff" : roles[0]}>
          {roles.map((role) => (
            <option key={role} value={role}>
              {ORG_ROLE_LABEL[role]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <FormActions>
        <SubmitButton pending={pending} pendingLabel={ACTIONS.adding}>
          Add organizer
        </SubmitButton>
        <FormMessage error={state.error} success={state.ok ? "Organizer added." : null} />
      </FormActions>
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
  const [, startTransition] = useTransition();
  const error = removeState.error ?? changeState.error;
  const selectId = `role-${roleId}`;

  function remove() {
    const data = new FormData();
    data.set("roleId", roleId);
    startTransition(() => removeAction(data));
  }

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
            {changing ? ACTIONS.saving : "Save role"}
            <span className="sr-only"> for {name}</span>
          </Button>
        </form>
        <ConfirmDialog
          trigger={
            <Button type="button" variant="ghost" size="sm" disabled={removing} aria-label={`${ACTIONS.remove} ${name}`}>
              <Trash2 aria-hidden="true" className="size-4" />
              <span className="hidden sm:inline">{ACTIONS.remove}</span>
            </Button>
          }
          title={`Remove ${name} as an organizer?`}
          description="They lose access to this organization's events straight away. You can add them again later."
          confirmLabel={ACTIONS.remove}
          pendingLabel={ACTIONS.removing}
          pending={removing}
          onConfirm={remove}
        />
      </div>
      <FormMessage error={error} />
    </div>
  );
}
