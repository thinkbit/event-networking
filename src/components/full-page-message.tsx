import { BrandSplit } from "@/components/brand/brand-split";

/**
 * The centered 403 / 404 pages that sit outside the app shell (no header, no sidebar). Wrap an
 * <EmptyState headingLevel="h1">.
 */
export function FullPageMessage({ children }: { children: React.ReactNode }) {
  return (
    <BrandSplit>
      <div className="w-full max-w-lg">{children}</div>
    </BrandSplit>
  );
}
