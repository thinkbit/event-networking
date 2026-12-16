"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { CircleCheck, CircleOff, MapPin, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  createLocation,
  deleteLocation,
  renameLocation,
  setLocationActive,
  setLocationReservation,
  type ActionResult,
} from "@/app/(app)/organize/schedule/actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { Field } from "@/components/forms/form";
import { Section } from "@/components/page/section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ACTIONS } from "@/config/copy";
import { LOCATION_NAME_MAX } from "@/lib/domain/schedule";
import type { ScheduleGroup, ScheduleLocation } from "@/lib/schedule/data";

type Props = { eventId: string; locations: ScheduleLocation[]; groups?: ScheduleGroup[] };

const NOT_RESERVED = "";

/** "Reserved for" options: every meeting, or one attendee group (NET-05-5). */
function ReservationOptions({ groups }: { groups: ScheduleGroup[] }) {
  return (
    <>
      <option value={NOT_RESERVED}>Any meeting (not reserved)</option>
      {groups.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
    </>
  );
}

function report(result: ActionResult): boolean {
  if (result.ok) toast.success(result.message);
  else toast.error(result.message);
  return result.ok;
}

export function LocationManager({ eventId, locations, groups = [] }: Props) {
  const id = useId();
  const nameId = `${id}-name`;
  const reservedId = `${id}-reserved`;
  const [name, setName] = useState("");
  const [reservedGroupId, setReservedGroupId] = useState(NOT_RESERVED);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Keyboard focus (NET-05-4): after a delete the row is gone, so the focus goes to the "New location
  // name" field instead of falling to the top of the page.
  const deletingId = useRef<string | null>(null);
  useEffect(() => {
    if (deletingId.current && !locations.some((l) => l.id === deletingId.current)) {
      deletingId.current = null;
      document.getElementById(nameId)?.focus();
    }
  }, [locations, nameId]);

  function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await createLocation({ eventId, name, reservedGroupId: reservedGroupId || null });
      if (result.ok) {
        toast.success(result.message);
        setName("");
        setReservedGroupId(NOT_RESERVED);
      } else {
        setError(result.message);
      }
      // Back to the name field: ready for the next location, or to fix this one.
      document.getElementById(nameId)?.focus();
    });
  }

  return (
    <Section
      title="Locations"
      description="Tables or rooms where meetings happen. Each location hosts one meeting per slot; accepted meetings get a free location automatically. Reserve a location for an attendee group (e.g. sponsor booths): meetings with someone in that group use it first, other meetings never get it."
      contentClassName="space-y-4"
    >
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <Field
          id={nameId}
          label="New location name"
          error={error}
          className="min-w-48 flex-1"
        >
          <Input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            placeholder="e.g. Table 6 or Meeting Room A"
            maxLength={LOCATION_NAME_MAX}
            required
          />
        </Field>
        {groups.length > 0 && (
          <Field id={reservedId} label="Reserved for" className="w-full sm:w-56">
            <NativeSelect value={reservedGroupId} onChange={(e) => setReservedGroupId(e.target.value)}>
              <ReservationOptions groups={groups} />
            </NativeSelect>
          </Field>
        )}
        <Button
          type="submit"
          disabled={!pending && name.trim() === ""}
          aria-disabled={pending || undefined}
          className="aria-disabled:cursor-progress aria-disabled:opacity-70"
        >
          <Plus aria-hidden="true" />
          {pending ? ACTIONS.adding : "Add location"}
        </Button>
      </form>

      {locations.length === 0 ? (
        <EmptyState
          icon={MapPin}
          headingLevel="h3"
          title="No locations yet"
          description="Add the tables or rooms where attendees meet. Meetings can only be accepted when a location is free."
        />
      ) : (
        <ul className="divide-y rounded-lg border">
          {locations.map((l) => (
            <LocationRow
              key={l.id}
              location={l}
              groups={groups}
              onDeleting={(deleting) => {
                deletingId.current = deleting ? l.id : null;
              }}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

function LocationRow({
  location: l,
  groups,
  onDeleting,
}: {
  location: ScheduleLocation;
  groups: ScheduleGroup[];
  /** Tells the list a delete is on its way (true) or failed (false), so it can move the focus once the row is gone. */
  onDeleting: (deleting: boolean) => void;
}) {
  const id = useId();
  const renameId = `${id}-rename`;
  const renameButtonId = `${id}-rename-button`;
  const reserveId = `${id}-reserve`;
  const reserveButtonId = `${id}-reserve-button`;
  const [editing, setEditing] = useState(false);
  const [reserving, setReserving] = useState(false);
  const [groupId, setGroupId] = useState(l.reservedGroupId ?? NOT_RESERVED);
  const [name, setName] = useState(l.name);
  const [pending, startTransition] = useTransition();

  // Keyboard focus (NET-05-4): Rename moves the focus into the name field; Save, Cancel and Escape
  // bring it back to the Rename button of the same row.
  const focusAfter = useRef<string | null>(null);
  useEffect(() => {
    if (!focusAfter.current) return;
    const target = document.getElementById(focusAfter.current);
    if (target) {
      focusAfter.current = null;
      target.focus();
    }
  });

  function startEditing() {
    focusAfter.current = renameId;
    setEditing(true);
  }

  function stopEditing() {
    focusAfter.current = renameButtonId;
    setName(l.name);
    setEditing(false);
  }

  const run = (action: () => Promise<ActionResult>, after?: () => void) =>
    startTransition(async () => {
      if (report(await action())) after?.();
    });

  // Reserve (NET-05-5): same focus pattern as Rename.
  function startReserving() {
    focusAfter.current = reserveId;
    setGroupId(l.reservedGroupId ?? NOT_RESERVED);
    setReserving(true);
  }

  function stopReserving() {
    focusAfter.current = reserveButtonId;
    setReserving(false);
  }

  if (reserving) {
    return (
      <li className="p-3">
        <form
          className="flex flex-wrap items-end gap-2"
          aria-label={`Reserve ${l.name}`}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !pending) {
              e.preventDefault();
              stopReserving();
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (pending) return;
            run(() => setLocationReservation({ id: l.id, groupId: groupId || null }), stopReserving);
          }}
        >
          <Field
            id={reserveId}
            label={`${l.name} is reserved for`}
            hint="Meetings with someone in this group use it first; other meetings never get it."
            className="min-w-48 flex-1"
          >
            <NativeSelect value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <ReservationOptions groups={groups} />
            </NativeSelect>
          </Field>
          <Button
            type="submit"
            size="sm"
            aria-disabled={pending || undefined}
            className="aria-disabled:cursor-progress aria-disabled:opacity-70"
          >
            {pending ? ACTIONS.saving : ACTIONS.save}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={stopReserving} disabled={pending}>
            {ACTIONS.cancel}
          </Button>
        </form>
      </li>
    );
  }

  if (editing) {
    return (
      <li className="p-3">
        <form
          className="flex flex-wrap items-end gap-2"
          aria-label={`Rename ${l.name}`}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !pending) {
              e.preventDefault();
              stopEditing();
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (pending) return;
            run(
              () => renameLocation({ id: l.id, name }),
              () => {
                focusAfter.current = renameButtonId;
                setEditing(false);
              },
            );
          }}
        >
          <Field id={renameId} label={`New name for ${l.name}`} className="min-w-48 flex-1">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={LOCATION_NAME_MAX}
              required
            />
          </Field>
          <Button
            type="submit"
            size="sm"
            disabled={!pending && name.trim() === ""}
            aria-disabled={pending || undefined}
            className="aria-disabled:cursor-progress aria-disabled:opacity-70"
          >
            {pending ? ACTIONS.saving : ACTIONS.save}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={stopEditing} disabled={pending}>
            {ACTIONS.cancel}
          </Button>
        </form>
      </li>
    );
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 p-3">
      <div className="space-y-1">
        <p className="font-medium">{l.name}</p>
        <div className="flex flex-wrap gap-1.5">
          {l.active ? (
            <Badge variant="outline">
              <CircleCheck aria-hidden="true" />
              Active
            </Badge>
          ) : (
            <Badge variant="secondary">
              <CircleOff aria-hidden="true" />
              Inactive
            </Badge>
          )}
          {l.reservedGroupName && (
            <Badge variant="outline">
              <Star aria-hidden="true" />
              Reserved for {l.reservedGroupName}
            </Badge>
          )}
          <Badge variant="outline">
            {l.scheduledMeetings}{" "}
            {l.scheduledMeetings === 1 ? "meeting" : "meetings"} booked
          </Badge>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          id={renameButtonId}
          variant="outline"
          size="sm"
          onClick={startEditing}
          aria-label={`Rename ${l.name}`}
        >
          <Pencil aria-hidden="true" />
          {ACTIONS.rename}
        </Button>
        {groups.length > 0 && (
          <Button
            id={reserveButtonId}
            variant="outline"
            size="sm"
            onClick={startReserving}
            aria-label={`Reserve ${l.name} for a group`}
          >
            <Star aria-hidden="true" />
            Reserve
          </Button>
        )}
        {/* aria-disabled, not disabled, while it runs: the button keeps the keyboard focus (NET-05-4). */}
        <Button
          variant="outline"
          size="sm"
          aria-disabled={pending || undefined}
          aria-label={`${l.active ? "Deactivate" : "Activate"} ${l.name}`}
          className="aria-disabled:cursor-progress aria-disabled:opacity-70"
          onClick={() => {
            if (!pending) run(() => setLocationActive({ id: l.id, active: !l.active }));
          }}
        >
          {l.active ? "Deactivate" : "Activate"}
        </Button>
        <ConfirmDialog
          title={`Delete ${l.name}?`}
          description="This cannot be undone. A location with booked meetings cannot be deleted; deactivate it instead."
          confirmLabel={ACTIONS.delete}
          pendingLabel={ACTIONS.deleting}
          pending={pending}
          onConfirm={() =>
            new Promise<void>((resolve) => {
              onDeleting(true);
              startTransition(async () => {
                if (!report(await deleteLocation({ id: l.id }))) onDeleting(false);
                resolve();
              });
            })
          }
          trigger={
            <Button variant="ghost" size="sm" aria-label={`Delete ${l.name}`}>
              <Trash2 aria-hidden="true" />
              {ACTIONS.delete}
            </Button>
          }
        />
      </div>
    </li>
  );
}
