import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck } from "lucide-react";

import { JoinEventForm } from "@/components/profile/join-event-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { joinCodeSchema } from "@/lib/domain/profile-input";

export const metadata: Metadata = { title: "Join an event" };

/**
 * Invite link: /join/<code>. Signed-out visitors are sent to /login first and come back here (the
 * proxy keeps the path in ?next=). Joining is a POST (button), never a side effect of opening the
 * link, so link previews and prefetching cannot join anyone.
 */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

export default async function JoinPage({ params }: PageProps<"/join/[code]">) {
  const { code } = await params;
  const parsed = joinCodeSchema.safeParse(safeDecode(code));

  return (
    <div className="mx-auto max-w-md space-y-4">
      <Card>
        <CardHeader>
          <div className="mb-2 flex size-12 items-center justify-center rounded-full bg-accent text-brand">
            <MailCheck aria-hidden="true" className="size-6" />
          </div>
          <CardTitle className="text-xl">
            <h1>Join an event</h1>
          </CardTitle>
          <CardDescription>
            {parsed.success
              ? "You opened an invite. Confirm to join the event and build your profile."
              : "This invite link does not look right. Check it, or enter the join code yourself."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <JoinEventForm defaultCode={parsed.success ? parsed.data : ""} submitLabel="Join this event" />
        </CardContent>
      </Card>
      <p className="text-center text-sm text-muted-foreground">
        <Button asChild variant="link">
          <Link href="/">Back to My events</Link>
        </Button>
      </p>
    </div>
  );
}
