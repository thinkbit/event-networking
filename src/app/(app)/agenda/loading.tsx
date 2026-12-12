import { Page } from "@/components/page/page";
import { PageSkeleton } from "@/components/page-skeleton";

/** Shown while the agenda (or the "propose a new time" page) loads: same width and header shape. */
export default function AgendaLoading() {
  return (
    <Page width="narrow">
      <PageSkeleton label="Loading your agenda" />
    </Page>
  );
}
