"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { setAttendeeGroup } from "@/app/(app)/organize/interests/groups/actions";
import { NativeSelect } from "@/components/ui/native-select";
import type { GroupSummary } from "@/lib/domain/groups";

const NONE = "";

/** One attendee's group (one each). Saves on change; goes back to the old group if the save fails. */
export function AssignGroupSelect({
  eventId,
  attendeeId,
  attendeeName,
  groupId,
  groups,
}: {
  eventId: string;
  attendeeId: string;
  attendeeName: string;
  groupId: string | null;
  groups: GroupSummary[];
}) {
  const [value, setValue] = useState(groupId ?? NONE);
  const [pending, startTransition] = useTransition();

  function change(next: string) {
    const previous = value;
    setValue(next);
    startTransition(async () => {
      try {
        const result = await setAttendeeGroup({ eventId, attendeeId, groupId: next === NONE ? null : next });
        if (result.ok) {
          const name = groups.find((g) => g.id === next)?.name;
          toast.success(name ? `${attendeeName} is now in ${name}.` : `${attendeeName} now has no group.`);
        } else {
          toast.error(result.message);
          setValue(previous);
        }
      } catch {
        toast.error("Something went wrong. Please try again.");
        setValue(previous);
      }
    });
  }

  return (
    <NativeSelect
      aria-label={`Group of ${attendeeName}`}
      value={value}
      disabled={pending}
      aria-busy={pending || undefined}
      onChange={(e) => change(e.target.value)}
      className="md:w-48"
    >
      <option value={NONE}>No group</option>
      {groups.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
    </NativeSelect>
  );
}
