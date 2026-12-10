import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { ArrowLeft, CalendarDays, UserPlus } from "lucide-react";

import { QrCode } from "@/components/contacts/qr-code";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getActiveAttendance } from "@/lib/attendee/attendance";
import { loadMyBadgeCode } from "@/lib/attendee/contacts";
import { badgeLink } from "@/lib/domain/contacts";
import { getSiteUrl } from "@/lib/env";

export const metadata: Metadata = { title: "My badge" };

/** The request's own origin, used only when NEXT_PUBLIC_SITE_URL is not set. */
async function requestOrigin(): Promise<string | undefined> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return undefined;
  return `${h.get("x-forwarded-proto") ?? "http"}://${host}`;
}

/**
 * The caller's badge: a QR code of a link that carries their badge code. Another attendee scans it
 * with their phone's camera; it opens "Add contact" with the code filled in, and saving is one tap.
 * The code is read with my_badge_code(), which answers only for the caller.
 */
export default async function BadgePage() {
  const { active } = await getActiveAttendance();

  if (!active) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">My badge</h1>
        <EmptyState
          icon={CalendarDays}
          title="Join an event to get your badge"
          description="Your badge QR belongs to the event you have joined."
          action={
            <Button asChild>
              <Link href="/">Join an event</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const code = await loadMyBadgeCode(active.event.id);
  if (!code) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">My badge</h1>
        <EmptyState
          title="Your badge is not ready"
          description="We could not find your badge for this event. Try again in a moment, or check that you have joined the event."
          action={
            <Button asChild variant="outline">
              <Link href="/contacts">Back to contacts</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const link = badgeLink(getSiteUrl(await requestOrigin()), code);

  return (
    <div className="mx-auto max-w-md space-y-4">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/contacts">
          <ArrowLeft aria-hidden="true" />
          My contacts
        </Link>
      </Button>

      <Card>
        <CardHeader className="text-center">
          <CardTitle>
            <h1 className="text-xl">{active.profile.name}</h1>
          </CardTitle>
          <CardDescription>
            {[active.profile.jobTitle, active.profile.company].filter(Boolean).join(" · ") || active.event.name}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <QrCode
            value={link}
            label={`Badge QR code of ${active.profile.name}. Scan it with a phone camera to save this contact.`}
            className="mx-auto w-full max-w-72 rounded-xl border"
          />
          <p className="text-center text-sm text-muted-foreground">
            Let another attendee scan this with their phone&apos;s camera to save you as a contact.
          </p>
          <div className="rounded-lg bg-muted/60 p-3 text-center">
            <p className="text-xs text-muted-foreground">Can&apos;t scan? Share this badge code</p>
            <p className="mt-1 font-mono text-sm break-all select-all">{code}</p>
          </div>
          <p className="text-center text-xs text-muted-foreground">
            Only share your badge with people you want to be saved by. It does not show your email.
          </p>
        </CardContent>
      </Card>

      <Button asChild variant="outline" className="w-full">
        <Link href="/contacts/add">
          <UserPlus aria-hidden="true" />
          Add someone else&apos;s badge
        </Link>
      </Button>
    </div>
  );
}
