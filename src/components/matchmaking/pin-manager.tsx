"use client";

import { useState, useTransition } from "react";
import { Pin } from "lucide-react";
import { toast } from "sonner";

import { pinPerson, unpinPerson } from "@/app/(app)/organize/matchmaking/actions";
import { EmptyState } from "@/components/empty-state";
import { Field, FormActions, FormMessage, SubmitButton } from "@/components/forms/form";
import { ItemList, ItemRow } from "@/components/item-list";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { ACTIONS } from "@/config/copy";
import type { MatchmakingPin, PinChoice } from "@/lib/organizer/matchmaking";

type Props = {
  eventId: string;
  pins: MatchmakingPin[];
  groups: { id: string; name: string }[];
  people: PinChoice[];
  peopleTruncated: boolean;
  canEdit: boolean;
};

type Answer = { ok: boolean; message: string };

/** Pins: "recommend this person to everyone in that group". Staff see the list but cannot change it. */
export function PinManager({ eventId, pins, groups, people, peopleTruncated, canEdit }: Props) {
  const [attendeeId, setAttendeeId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [answer, setAnswer] = useState<{ error?: string; success?: string }>({});
  const [pending, startTransition] = useTransition();

  function pin() {
    if (!attendeeId || !groupId) {
      setAnswer({ error: "Pick a person and a group." });
      return;
    }
    setAnswer({});
    startTransition(async () => {
      try {
        const result: Answer = await pinPerson({ eventId, attendeeId, groupId });
        setAnswer(result.ok ? { success: result.message } : { error: result.message });
        if (result.ok) setAttendeeId("");
      } catch {
        setAnswer({ error: "Something went wrong. Please try again." });
      }
    });
  }

  function unpin(pinId: string) {
    startTransition(async () => {
      try {
        const result: Answer = await unpinPerson({ eventId, pinId });
        if (result.ok) toast.success(result.message);
        else toast.error(result.message);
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
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              pin();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                id="pin-person"
                label="Person to feature"
                hint={peopleTruncated ? `Only the first ${people.length} attendees by name are listed.` : undefined}
              >
                <NativeSelect value={attendeeId} onChange={(e) => setAttendeeId(e.target.value)} disabled={pending}>
                  <option value="">Choose a person</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.groupName ? ` (${p.groupName})` : ""}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="pin-group" label="Recommend to everyone in">
                <NativeSelect value={groupId} onChange={(e) => setGroupId(e.target.value)} disabled={pending}>
                  <option value="">Choose a group</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <FormActions>
              <SubmitButton pending={pending} pendingLabel={ACTIONS.adding}>
                <Pin aria-hidden="true" />
                Pin
              </SubmitButton>
              <FormMessage error={answer.error} success={answer.success} />
            </FormActions>
          </form>
        ))}

      {pins.length === 0 ? (
        <EmptyState
          icon={Pin}
          title="No one is featured yet"
          description="Pin a sponsor to your buyers, for example, and they appear at the top of each buyer's recommendations with a Featured label."
          headingLevel="h3"
        />
      ) : (
        <ItemList label="Pinned people">
          {pins.map((pin) => (
            <ItemRow key={pin.id}>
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
                  aria-label={`${ACTIONS.remove} ${pin.attendeeName} from ${pin.groupName}`}
                  onClick={() => unpin(pin.id)}
                >
                  {ACTIONS.remove}
                </Button>
              )}
            </ItemRow>
          ))}
        </ItemList>
      )}

      {!canEdit && (
        <p className="text-sm font-medium" role="note">
          Only owners and admins can pin or unpin people.
        </p>
      )}
    </div>
  );
}
