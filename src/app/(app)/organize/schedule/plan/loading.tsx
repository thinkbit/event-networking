import { PageSkeleton } from "@/components/page-skeleton";

/** Shown while the table plan loads. */
export default function TablePlanLoading() {
  return <PageSkeleton label="Loading the table plan" variant="table" />;
}
