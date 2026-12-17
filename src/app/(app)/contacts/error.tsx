"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

/** Error state of /contacts, /contacts/badge and /contacts/add (for example the database is unreachable). */
export default function ContactsError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert">
      <EmptyState
        icon={TriangleAlert}
        title="We could not load your contacts"
        description="Check your connection and try again. Your saved contacts and notes are not lost."
        headingLevel="h1"
        action={<Button onClick={() => retry()}>Try again</Button>}
      />
    </div>
  );
}
