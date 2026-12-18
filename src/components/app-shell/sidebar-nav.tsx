"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { getNavSections, isNavItemActive } from "@/config/navigation";
import type { Role } from "@/lib/auth/roles";
import { cn } from "@/lib/utils";

type SidebarNavProps = {
  role: Role;
  isOrganizer: boolean;
  /** Called after a link is clicked (used to close the mobile sheet). */
  onNavigate?: () => void;
};

export function SidebarNav({ role, isOrganizer, onNavigate }: SidebarNavProps) {
  const pathname = usePathname();

  return (
    <nav aria-label="Main" className="flex flex-col gap-6 p-3">
      {getNavSections({ role, isOrganizer }).map((section) => (
        <div key={section.title}>
          <p className="px-3 pb-2 text-xs font-bold text-muted-foreground">
            {section.title}
          </p>
          <ul className="flex flex-col gap-1">
            {section.items.map((item) => {
              const active = isNavItemActive(item, pathname);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-semibold text-sidebar-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50 [&_svg]:text-muted-foreground",
                      active && "bg-sidebar-accent font-bold text-sidebar-accent-foreground shadow-[inset_3px_0_0_var(--brand)] hover:bg-sidebar-accent [&_svg]:text-brand",
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    {item.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
