import { FilterNav } from "@/components/filter-nav";

/**
 * Switches between the parts of "Tags & groups": tags, groups with their rules, and the onboarding
 * questions (NET-03-5). Keeps the event.
 */
export function InterestsTabs({ current, eventId }: { current: "tags" | "groups" | "questions"; eventId: string }) {
  const query = `?event=${encodeURIComponent(eventId)}`;
  return (
    <FilterNav
      label="Tags & groups sections"
      items={[
        { key: "tags", label: "Tags", href: `/organize/interests${query}`, active: current === "tags" },
        { key: "groups", label: "Groups & rules", href: `/organize/interests/groups${query}`, active: current === "groups" },
        {
          key: "questions",
          label: "Onboarding questions",
          href: `/organize/interests/questions${query}`,
          active: current === "questions",
        },
      ]}
    />
  );
}
