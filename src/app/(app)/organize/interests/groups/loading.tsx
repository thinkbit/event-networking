import { PageSkeleton } from "@/components/page-skeleton";

/** Placeholder while the groups, the rule grid and the attendee list load. */
export default function GroupsLoading() {
  return <PageSkeleton label="Loading groups and rules" variant="table" />;
}
