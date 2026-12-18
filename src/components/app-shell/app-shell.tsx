import Link from "next/link";

import { ProductMark, Wordmark } from "@/components/brand/brand";
import { APP_SHORT_NAME } from "@/config/app";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import type { CurrentUser } from "@/lib/auth/session";
import { MobileNav } from "./mobile-nav";
import { SidebarNav } from "./sidebar-nav";
import { UserMenu } from "./user-menu";

/** Header + role-based sidebar (sheet on mobile) + main content area. */
export function AppShell({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-md print:hidden bg-background px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:ring-[3px] focus:ring-ring/50"
      >
        Skip to content
      </a>

      {/* White header with the ThinkBIT Labs stripe (blue, green, violet) on top (UI.md "Brand"). */}
      <header className="sticky top-0 z-40 flex print:hidden h-(--header-height) items-center gap-2 border-b bg-card px-3 text-card-foreground md:px-6">
        <div aria-hidden="true" className="brand-stripe absolute inset-x-0 top-0 h-1.25" />
        <MobileNav role={user.role} isOrganizer={user.isOrganizer} />
        <Link
          href="/"
          className="flex items-center rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Wordmark className="hidden sm:flex" />
          <span className="flex items-center gap-2 font-bold sm:hidden">
            <ProductMark />
            {APP_SHORT_NAME}
          </span>
        </Link>
        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
          <UserMenu
            name={user.name}
            seed={user.id}
            email={user.email}
            avatarUrl={user.avatarUrl}
            role={user.role}
            isOrganizer={user.isOrganizer}
          />
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="sticky top-(--header-height) hidden print:hidden! h-[calc(100vh-var(--header-height))] w-(--sidebar-width) shrink-0 overflow-y-auto border-r bg-sidebar md:block">
          <SidebarNav role={user.role} isOrganizer={user.isOrganizer} />
        </aside>
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none md:p-8 print:p-0">
          <div className="mx-auto w-full max-w-6xl print:max-w-none">{children}</div>
        </main>
      </div>
    </div>
  );
}
