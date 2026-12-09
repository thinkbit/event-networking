import Link from "next/link";
import { UserX } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

export default function PersonNotFound() {
  return (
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
  );
}
