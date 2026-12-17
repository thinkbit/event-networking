import { Page } from "@/components/page/page";
import { PageSkeleton } from "@/components/page-skeleton";

/** Shown while the meeting requests load: same width and header shape as the page. */
export default function RequestsLoading() {
  return (
    <Page width="narrow">
      <PageSkeleton label="Loading meeting requests" />
    </Page>
  );
}
