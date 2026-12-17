import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { CalendarDays, UserPlus } from "lucide-react";

import { QrCode } from "@/components/contacts/qr-code";
import { EmptyState } from "@/components/empty-state";
import { Page, PageHeader } from "@/components/page/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getActiveAttendance } from "@/lib/attendee/attendance";
import { loadMyBadgeCode } from "@/lib/attendee/contacts";
import { badgeLink, formatBadgeCode } from "@/lib/domain/contacts";
import { getSiteUrl } from "@/lib/env";

export const metadata: Metadata = { title: "My badge" };

const CRUMBS = [{ label: "My contacts", href: "/contacts" }, { label: "My badge" }];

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
      <Page>
        <PageHeader title="My badge" breadcrumbs={CRUMBS} />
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
      </Page>
    );
  }

  const code = await loadMyBadgeCode(active.event.id);
  if (!code) {
    return (
      <Page>
        <PageHeader title="My badge" breadcrumbs={CRUMBS} />
        <EmptyState
          title="Your badge is not ready"
          description="We could not find your badge for this event. Try again in a moment, or check that you have joined the event."
          action={
            <Button asChild variant="outline">
              <Link href="/contacts">Back to contacts</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const link = badgeLink(getSiteUrl(await requestOrigin()), code);

  return (
    <Page width="card">
      <PageHeader title="My badge" breadcrumbs={CRUMBS} />

      <Card>
        <CardHeader className="px-4 text-center sm:px-6">
          <CardTitle className="text-xl">{active.profile.name}</CardTitle>
          <CardDescription>
            {[active.profile.jobTitle, active.profile.company].filter(Boolean).join(" · ") || active.event.name}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 px-4 sm:px-6">
          {/*
            NET-07-4: as wide as the card allows (at least 300 CSS px on a 375 px phone, about 5 cm), so
            a phone camera reads it from about 50 cm; the code is printed right under it, in groups of four.
          */}
          <figure className="space-y-3">
            <QrCode
              value={link}
              label={`Badge QR code of ${active.profile.name}. Scan it with a phone camera to save this contact.`}
              className="mx-auto w-full max-w-80 rounded-xl border"
            />
            <figcaption className="text-center">
              <span className="block text-sm text-muted-foreground">Badge code</span>
              <span
                data-slot="badge-code"
                className="mx-auto mt-1 block max-w-80 font-mono text-lg font-medium tracking-wide text-balance break-words select-all"
              >
                {formatBadgeCode(code)}
              </span>
            </figcaption>
          </figure>
          <p className="text-center text-sm text-muted-foreground">
            Let another attendee scan the QR with their phone&apos;s camera to save you as a contact. If it does not
            scan, they can type the badge code in Add contact.
          </p>
          <p className="text-center text-xs text-muted-foreground">
            Only share your badge with people you want to be saved by. It does not show your email.
          </p>
        </CardContent>
      </Card>

      <Button asChild variant="outline" className="h-11 w-full sm:h-9">
        <Link href="/contacts/add">
          <UserPlus aria-hidden="true" />
          Add someone else&apos;s badge
        </Link>
      </Button>
    </Page>
  );
}
