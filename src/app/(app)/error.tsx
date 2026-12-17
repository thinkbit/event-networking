"use client";

import { RouteError } from "@/components/error-state";

/** Shown when a signed-in page fails to load (for example the database is unreachable). */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} />;
}
