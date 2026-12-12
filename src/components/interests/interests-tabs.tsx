import { FilterNav } from "@/components/filter-nav";

/** Switches between the two halves of "Tags & groups": tags, and groups with their rules. Keeps the event. */
export function InterestsTabs({ current, eventId }: { current: "tags" | "groups"; eventId: string }) {
  const query = `?event=${encodeURIComponent(eventId)}`;
  return (
    <FilterNav
      label="Tags & groups sections"
      items={[
        { key: "tags", label: "Tags", href: `/organize/interests${query}`, active: current === "tags" },
        { key: "groups", label: "Groups & rules", href: `/organize/interests/groups${query}`, active: current === "groups" },
      ]}
    />
  );
}
