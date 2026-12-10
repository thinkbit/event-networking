import Link from "next/link";

import { Button } from "@/components/ui/button";

export type FilterNavItem = {
  key: string;
  label: string;
  href: string;
  active: boolean;
  /** How many rows the filter holds. */
  count?: number;
};

/**
 * Status / day / organization switcher: a row of links, the current one filled. Plain server-rendered
 * links (no JavaScript, shareable URLs, `aria-current="page"`). Use it for every "All | Open | Closed" row.
 */
export function FilterNav({ label, items }: { label: string; items: FilterNavItem[] }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {items.map((item) => (
        <Button key={item.key} asChild size="sm" variant={item.active ? "default" : "outline"}>
          <Link href={item.href} aria-current={item.active ? "page" : undefined}>
            {item.label}
            {item.count !== undefined && <span className="tabular-nums">({item.count})</span>}
          </Link>
        </Button>
      ))}
    </nav>
  );
}
