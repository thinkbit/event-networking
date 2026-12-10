import type { Metadata } from "next";
import Link from "next/link";
import { ShieldX } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { FullPageMessage } from "@/components/full-page-message";
import { Button } from "@/components/ui/button";
import { ACTIONS } from "@/config/copy";

export const metadata: Metadata = { title: "Access denied" };

// Shown (with HTTP 403) when a non-admin opens /admin/*. See src/lib/supabase/middleware.ts.
export default function ForbiddenPage() {
  return (
    <FullPageMessage>
      <EmptyState
        icon={ShieldX}
        title="403 · Access denied"
        description="You don't have permission to view this page. Ask an admin if you think this is a mistake."
        headingLevel="h1"
        action={
          <Button asChild variant="outline">
            <Link href="/">{ACTIONS.backToHome}</Link>
          </Button>
        }
      />
    </FullPageMessage>
  );
}
