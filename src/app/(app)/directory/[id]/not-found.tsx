import Link from "next/link";
import { UserX } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Page } from "@/components/page/page";
import { Button } from "@/components/ui/button";

export default function PersonNotFound() {
  return (
    <Page width="narrow">
      <EmptyState
        icon={UserX}
        title="Profile not found"
        description="This person is not in your current event, or their profile is not visible to you."
        headingLevel="h1"
        action={
          <Button asChild variant="outline">
            <Link href="/directory">Back to people</Link>
          </Button>
        }
      />
    </Page>
  );
}
