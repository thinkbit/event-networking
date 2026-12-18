import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

export type Crumb = { label: string; href?: string };

/**
 * Where this page sits ("Events › Sample Business Expo 2026"). Parents are links, the last item is the
 * current page. Top-level pages (the ones in the sidebar) have none: the sidebar already says where you are.
 */
export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${index}-${item.label}`} className="flex min-w-0 items-center gap-1.5">
              {item.href && !last ? (
                <Link
                  href={item.href}
                  className="inline-flex min-h-6 items-center rounded-sm underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {item.label}
                </Link>
              ) : (
                <span aria-current={last ? "page" : undefined} className={cn("truncate", last && "font-medium text-foreground")}>
                  {item.label}
                </span>
              )}
              {!last && <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

type PageHeaderProps = {
  /** The page's one <h1>. Sentence case. */
  title: string;
  /** One or two sentences under the title: what the page is for, or which event it shows. */
  description?: React.ReactNode;
  /** Parent pages, for pages below a sidebar item. */
  breadcrumbs?: Crumb[];
  /** Small status chips beside the title (event status, "Current event"). */
  badges?: React.ReactNode;
  /**
   * Controls on the right (below the title on a phone): an event picker first, then buttons. The primary
   * action is the last item and the only default-variant button; the others are `variant="outline"`.
   */
  actions?: React.ReactNode;
  /** Id for the <h1>; also makes it programmatically focusable (focus fallback after an action removes a card). */
  titleId?: string;
};

/** The top of every page: breadcrumbs, title (+ badges), description and the page's actions. */
export function PageHeader({ title, description, breadcrumbs, badges, actions, titleId }: PageHeaderProps) {
  return (
    <header className="space-y-3">
      {breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id={titleId} tabIndex={titleId ? -1 : undefined} className="text-3xl leading-tight font-bold tracking-tight break-words outline-none sm:text-4xl">{title}</h1>
            {badges}
          </div>
          {description && <div className="max-w-prose text-base text-muted-foreground">{description}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-end gap-2 sm:justify-end">{actions}</div>}
      </div>
    </header>
  );
}

const WIDTHS = {
  /** Lists, dashboards, two-column pages: the shell's full width. */
  full: "",
  /** One column of reading width: a profile, a list of people. */
  narrow: "mx-auto max-w-3xl",
  /** A single form. */
  form: "mx-auto max-w-2xl",
  /** A single card on its own (invite link). */
  card: "mx-auto max-w-md",
} as const;

type PageProps = {
  width?: keyof typeof WIDTHS;
  className?: string;
  children: React.ReactNode;
};

/** Wrapper of every page body: the same width choices and the same vertical rhythm (`space-y-6`). */
export function Page({ width = "full", className, children }: PageProps) {
  return <div className={cn("space-y-6", WIDTHS[width], className)}>{children}</div>;
}
