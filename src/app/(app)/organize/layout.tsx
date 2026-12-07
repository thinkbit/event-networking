import { requireOrganizer } from "@/lib/auth/session";

// Second line of defense after src/proxy.ts: /organize pages need at least one org role.
// This does NOT check a specific event: scope every query to an event and rely on RLS
// (networking.can_manage_event) for the real check.
export default async function OrganizeLayout({ children }: LayoutProps<"/organize">) {
  await requireOrganizer();
  return children;
}
