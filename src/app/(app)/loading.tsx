import { PageSkeleton } from "@/components/page-skeleton";

/** Fallback while any signed-in page loads. Pages with their own loading.tsx override it. */
export default function AppLoading() {
  return <PageSkeleton />;
}
