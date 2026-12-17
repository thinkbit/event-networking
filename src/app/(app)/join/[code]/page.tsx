import type { Metadata } from "next";
import { Page, PageHeader } from "@/components/page/page";
import { JoinEventForm } from "@/components/profile/join-event-form";
import { Card, CardContent } from "@/components/ui/card";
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
    <Page width="form">
      <PageHeader
        breadcrumbs={[{ label: "My events", href: "/" }, { label: "Join an event" }]}
        title="Join an event"
        description={
          parsed.success
            ? "You opened an invite. Confirm to join the event and build your profile."
            : "This invite link does not look right. Check it, or enter the join code yourself."
        }
      />
      <Card>
        <CardContent>
          <JoinEventForm defaultCode={parsed.success ? parsed.data : ""} submitLabel="Join this event" />
        </CardContent>
      </Card>
    </Page>
  );
}
