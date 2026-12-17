import { PageSkeleton } from "@/components/page-skeleton";

/** Shown while the the booking form page loads. */
export default function BookMeetingLoading() {
  return <PageSkeleton label="Loading the booking form" variant="form" />;
}
