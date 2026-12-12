"use client";

import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";

import { ACTIONS } from "@/config/copy";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

type DirectoryFilterSheetProps = {
  /** How many filters are set (shown on the button). */
  count: number;
  /** True when anything, the search text included, narrows the list: shows "Clear filters". */
  active: boolean;
  /** The sheet's fields, rendered by the server (company, group, tag, tag as, and the carried search). */
  children: React.ReactNode;
};

/** Phones: "Filters" opens a sheet with the filter fields. Submitting is a normal GET, which reloads the page and closes it. */
export function DirectoryFilterSheet({
  count,
  active,
  children,
}: DirectoryFilterSheetProps) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" className="w-full">
          <SlidersHorizontal aria-hidden="true" />
          Filters
          {count > 0 && (
            <Badge aria-hidden="true" className="ml-1">
              {count}
            </Badge>
          )}
          {count > 0 && <span className="sr-only">({count} active)</span>}
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-sm">
        <form
          method="get"
          action="/directory"
          className="flex min-h-full flex-col"
        >
          <SheetHeader>
            <SheetTitle>Filters</SheetTitle>
            <SheetDescription>
              Narrow the list of people. Results update when you press Apply
              filters.
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 px-4 pb-4">{children}</div>
          <SheetFooter>
            <Button type="submit">{ACTIONS.applyFilters}</Button>
            {active && (
              <Button asChild variant="ghost">
                <Link href="/directory">{ACTIONS.clearFilters}</Link>
              </Button>
            )}
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
