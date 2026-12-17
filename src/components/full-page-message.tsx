/**
 * The centered 403 / 404 pages that sit outside the app shell (no header, no sidebar). Wrap an
 * <EmptyState headingLevel="h1">.
 */
export function FullPageMessage({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-lg">{children}</div>
    </main>
  );
}
