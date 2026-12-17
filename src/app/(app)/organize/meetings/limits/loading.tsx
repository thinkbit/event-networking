import { PageSkeleton } from "@/components/page-skeleton";

/** Shown while the request limits page loads. */
export default function RequestLimitsLoading() {
  return <PageSkeleton label="Loading request limits" variant="form" />;
}
