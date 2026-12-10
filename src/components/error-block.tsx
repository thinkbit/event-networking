import { TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";

type ErrorBlockProps = {
  title: string;
  description: React.ReactNode;
  /** A "Try again" link or button. Without one, the description says to refresh. */
  action?: React.ReactNode;
};

/**
 * A part of a page that could not load ("Could not load the meetings") while the rest still works.
 * Same look as an empty state, with the warning icon. For a whole page that failed, error.tsx and
 * `RouteError` take over.
 */
export function ErrorBlock({ title, description, action }: ErrorBlockProps) {
  return <EmptyState icon={TriangleAlert} title={title} description={description} action={action} />;
}
