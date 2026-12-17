import Link from "next/link";
import { FileQuestionMark } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { FullPageMessage } from "@/components/full-page-message";
import { Button } from "@/components/ui/button";
import { ACTIONS } from "@/config/copy";

export default function NotFound() {
  return (
    <FullPageMessage>
      <EmptyState
        icon={FileQuestionMark}
        title="Page not found"
        description="The page you are looking for does not exist or has moved."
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
