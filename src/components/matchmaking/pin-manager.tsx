"use client";

import { useState, useTransition } from "react";
import { Pin, PinOff } from "lucide-react";
import { toast } from "sonner";

import { pinPerson, unpinPerson } from "@/app/(app)/organize/matchmaking/actions";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { MatchmakingPin, PinChoice } from "@/lib/organizer/matchmaking";

type Props = {
  eventId: string;
  pins: MatchmakingPin[];
  groups: { id: string; name: string }[];
  people: PinChoice[];
  peopleTruncated: boolean;
  canEdit: boolean;
};

const SELECT =
  "h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 sm:h-9";

/** Pins: "recommend this person to everyone in that group". Staff see the list but cannot change it. */
export function PinManager({ eventId, pins, groups, people, peopleTruncated, canEdit }: Props) {
  const [attendeeId, setAttendeeId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<{ ok: boolean; message: string }>, onSuccess?: () => void) {
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) {
          toast.success(result.message);
          onSuccess?.();
        } else {
          toast.error(result.message);
        }
      } catch {
        toast.error("Something went wrong. Please try again.");
      }
    });
  }

  return (
    <div className="space-y-5">
      {canEdit &&
        (groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Create attendee groups (for example Buyer and Sponsor) under Tags &amp; groups before pinning people to a group.
          </p>
        ) : (
          <form
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (!attendeeId || !groupId) {
                toast.error("Pick a person and a group.");
                return;
              }
              run(() => pinPerson({ eventId, attendeeId, groupId }), () => setAttendeeId(""));
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="pin-person">Person to feature</Label>
              <select id="pin-person" className={SELECT} value={attendeeId} onChange={(e) => setAttendeeId(e.target.value)} disabled={pending}>
                <option value="">Choose a person</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.groupName ? ` (${p.groupName})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pin-group">Recommend to everyone in</Label>
              <select id="pin-group" className={SELECT} value={groupId} onChange={(e) => setGroupId(e.target.value)} disabled={pending}>
                <option value="">Choose a group</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" disabled={pending} className="h-11 sm:h-9">
              <Pin aria-hidden="true" />
              Pin
            </Button>
            {peopleTruncated && (
              <p className="text-sm text-muted-foreground sm:col-span-3">Only the first {people.length} attendees by name are listed.</p>
            )}
          </form>
        ))}

      {pins.length === 0 ? (
        <EmptyState
          icon={Pin}
          title="No one is featured yet"
          description="Pin a sponsor to your buyers, for example, and they appear at the top of each buyer's recommendations with a Featured label."
        />
      ) : (
        <ul aria-label="Pinned people" className="divide-y rounded-xl border">
          {pins.map((pin) => (
            <li key={pin.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <p className="min-w-0 text-sm break-words">
                <span className="font-medium">{pin.attendeeName}</span> is featured to everyone in{" "}
                <span className="font-medium">{pin.groupName}</span>
              </p>
              {canEdit && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  className="h-11 sm:h-9"
                  aria-label={`Unpin ${pin.attendeeName} from ${pin.groupName}`}
                  onClick={() => run(() => unpinPerson({ eventId, pinId: pin.id }))}
                >
                  <PinOff aria-hidden="true" />
                  Unpin
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {!canEdit && (
        <p className="text-sm font-medium" role="note">
          Only owners and admins can pin or unpin people.
        </p>
      )}
    </div>
  );
}
