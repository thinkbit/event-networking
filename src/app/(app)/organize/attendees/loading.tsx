import { PageSkeleton } from "@/components/page-skeleton";

/** Placeholder while the join code, import form and invite list load. */
export default function AttendeesLoading() {
  return <PageSkeleton label="Loading attendees" variant="table" />;
}
