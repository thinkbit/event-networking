import { requireRole } from "@/lib/auth/session";

// Second line of defense after src/proxy.ts: every /admin page requires the PLATFORM admin role
// (networking.user_roles). Platform admins are read-only: build these pages without write actions.
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireRole("admin");
  return children;
}
