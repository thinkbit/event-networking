import { PageSkeleton } from "@/components/page-skeleton";

/** Shown while the meetings table loads. */
export default function MeetingsLoading() {
  return <PageSkeleton label="Loading meetings" variant="table" />;
}
