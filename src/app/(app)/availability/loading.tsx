import { Page } from "@/components/page/page";
import { PageSkeleton } from "@/components/page-skeleton";

/** Shown while the availability day view loads: same width and header shape. */
export default function AvailabilityLoading() {
  return (
    <Page width="narrow">
      <PageSkeleton label="Loading your availability" />
    </Page>
  );
}
