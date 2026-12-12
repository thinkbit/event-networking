import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";

import { cn } from "@/lib/utils";

type EmptyStateProps = {
  title: string;
  description?: React.ReactNode;
  icon?: LucideIcon;
  action?: React.ReactNode;
  headingLevel?: "h1" | "h2" | "h3";
  className?: string;
  children?: React.ReactNode;
};

/** Use for empty lists, "no results" and not-yet-built screens. It fills its container; the page decides the width. */
export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  headingLevel: Heading = "h2",
  className,
  children,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex w-full flex-col items-center rounded-xl border border-dashed bg-card px-6 py-12 text-center",
        className,
      )}
    >
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-accent text-brand">
        <Icon aria-hidden="true" className="size-6" />
      </div>
      <Heading className="text-lg font-semibold">{title}</Heading>
      {description && <p className="mt-2 max-w-prose text-sm text-muted-foreground">{description}</p>}
      {children}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
