import { cn } from "@/lib/utils";

type ItemListProps = {
  /** Names the list for screen readers. */
  label: string;
  className?: string;
  children: React.ReactNode;
};

/**
 * A list of rows with actions on the right (organizers, blocked people, locations, tags): one bordered
 * card with dividers. Rows are `ItemRow`s. For cards that open a page use `CardGrid`; for columns of
 * figures use `Table`.
 */
export function ItemList({ label, className, children }: ItemListProps) {
  return (
    <ul aria-label={label} className={cn("divide-y rounded-xl border bg-card", className)}>
      {children}
    </ul>
  );
}

/** One row: text on the left (`min-w-0`, so long names truncate), actions on the right (below it on a phone). */
export function ItemRow({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <li className={cn("flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between", className)}>{children}</li>
  );
}

/** A grid of cards (events, people): one column on a phone, two on a wide screen. */
export function CardGrid({ label, className, children }: ItemListProps) {
  return (
    <ul aria-label={label} className={cn("grid gap-3 lg:grid-cols-2", className)}>
      {children}
    </ul>
  );
}
