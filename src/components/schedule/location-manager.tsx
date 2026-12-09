"use client";

import { useId, useState, useTransition } from "react";
import { MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  createLocation,
  deleteLocation,
  renameLocation,
  setLocationActive,
  type ActionResult,
} from "@/app/(app)/organize/schedule/actions";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LOCATION_NAME_MAX } from "@/lib/domain/schedule";
import type { ScheduleLocation } from "@/lib/schedule/data";

type Props = { eventId: string; locations: ScheduleLocation[] };

function report(result: ActionResult): boolean {
  if (result.ok) toast.success(result.message);
  else toast.error(result.message);
  return result.ok;
}

export function LocationManager({ eventId, locations }: Props) {
  const id = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await createLocation({ eventId, name });
      if (result.ok) {
        toast.success(result.message);
        setName("");
      } else {
        setError(result.message);
      }
    });
  }

  return (
    <Card>
      <CardHeader className="space-y-1.5">
        <CardTitle>
          <h2 className="text-lg font-semibold">Locations</h2>
        </CardTitle>
        <CardDescription>
          Tables or rooms where meetings happen. Each location hosts one meeting per slot; accepted meetings get a free
          location automatically.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <div className="grid min-w-48 flex-1 gap-1.5">
            <Label htmlFor={`${id}-name`}>New location name</Label>
            <Input
              id={`${id}-name`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="e.g. Table 6 or Meeting Room A"
              maxLength={LOCATION_NAME_MAX}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              required
            />
          </div>
          <Button type="submit" disabled={pending || name.trim() === ""}>
            <Plus aria-hidden="true" />
            {pending ? "Adding…" : "Add location"}
          </Button>
        </form>
        <div aria-live="polite">
          {error && (
            <p id={`${id}-error`} className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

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
              <LocationRow key={l.id} location={l} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function LocationRow({ location: l }: { location: ScheduleLocation }) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(l.name);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<ActionResult>, after?: () => void) =>
    startTransition(async () => {
      if (report(await action())) after?.();
    });

  if (editing) {
    return (
      <li className="p-3">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => renameLocation({ id: l.id, name }),
              () => setEditing(false),
            );
          }}
        >
          <div className="grid min-w-48 flex-1 gap-1.5">
            <Label htmlFor={`${id}-rename`}>Name</Label>
            <Input id={`${id}-rename`} value={name} onChange={(e) => setName(e.target.value)} maxLength={LOCATION_NAME_MAX} required />
          </div>
          <Button type="submit" size="sm" disabled={pending || name.trim() === ""}>
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setName(l.name);
              setEditing(false);
            }}
          >
            Cancel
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
          {!l.active && <Badge variant="secondary">Inactive</Badge>}
          {l.reservedGroupName && <Badge variant="outline">Reserved: {l.reservedGroupName}</Badge>}
          <Badge variant="outline">
            {l.scheduledMeetings} {l.scheduledMeetings === 1 ? "meeting" : "meetings"} booked
          </Badge>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setEditing(true)} aria-label={`Rename ${l.name}`}>
          <Pencil aria-hidden="true" />
          Rename
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => run(() => setLocationActive({ id: l.id, active: !l.active }))}
        >
          {l.active ? "Deactivate" : "Activate"}
        </Button>
        {confirming ? (
          <>
            <Button
              variant="destructive"
              size="sm"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  report(await deleteLocation({ id: l.id }));
                  setConfirming(false);
                })
              }
            >
              {pending ? "Deleting…" : "Confirm delete"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={pending}>
              Keep
            </Button>
          </>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setConfirming(true)} aria-label={`Delete ${l.name}`}>
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
        )}
      </div>
    </li>
  );
}
