import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { AddOrganizerForm, OrganizerRowActions } from "@/components/events/organizer-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ORG_ROLES, ORG_ROLE_DESCRIPTION, ORG_ROLE_LABEL, assignableOrgRoles, canAssignOrgRole } from "@/lib/domain/events";
import { getMyOrgs, loadOrganizers } from "@/lib/organizer/events";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Organizers" };

export default async function OrganizersPage({ searchParams }: PageProps<"/organize/events/organizers">) {
  const { org: orgParam } = await searchParams;
  const orgs = await getMyOrgs();
  // Only the caller's own orgs can be picked; anything else falls back to the first one.
  const org = orgs.find((o) => o.orgId === orgParam) ?? orgs[0];
  if (!org) return null; // the /organize layout already requires an org role
  const organizers = await loadOrganizers(org.orgId);
  const roles = assignableOrgRoles(org.role);

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/organize/events">
          <ArrowLeft aria-hidden="true" />
          All events
        </Link>
      </Button>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Organizers</h1>
        <p className="text-sm text-muted-foreground">
          People who run {org.orgName}&apos;s events. You are {ORG_ROLE_LABEL[org.role].toLowerCase()}.
        </p>
      </div>

      {orgs.length > 1 && (
        <nav aria-label="Organizations" className="flex flex-wrap gap-2">
          {orgs.map((o) => (
            <Button key={o.orgId} asChild size="sm" variant={o.orgId === org.orgId ? "default" : "outline"}>
              <Link href={`/organize/events/organizers?org=${o.orgId}`} aria-current={o.orgId === org.orgId ? "page" : undefined}>
                {o.orgName}
              </Link>
            </Button>
          ))}
        </nav>
      )}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section aria-labelledby="organizers-heading" className="space-y-3">
          <h2 id="organizers-heading" className="text-lg font-semibold">
            Team ({organizers.length})
          </h2>
          <ul className="divide-y rounded-xl border bg-card">
            {organizers.map((person) => {
              const editable = canAssignOrgRole(org.role, person.role);
              return (
                <li key={person.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium">{person.name}</p>
                      <Badge variant={person.role === "owner" ? "default" : "outline"}>{ORG_ROLE_LABEL[person.role]}</Badge>
                    </div>
                    {person.email && <p className="truncate text-sm text-muted-foreground">{person.email}</p>}
                  </div>
                  {editable && <OrganizerRowActions roleId={person.id} name={person.name} role={person.role} roles={roles} />}
                </li>
              );
            })}
          </ul>
        </section>

        <div className="space-y-6">
          {roles.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">
                  <h2>Add an organizer</h2>
                </CardTitle>
                <CardDescription>
                  {org.role === "owner" ? "Owners add owners, admins and staff." : "Admins add admins and staff; only owners add owners."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <AddOrganizerForm orgId={org.orgId} roles={roles} />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">
                <h2>Roles</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3 text-sm">
                {ORG_ROLES.map((role) => (
                  <div key={role}>
                    <dt className={cn("font-medium", role === org.role && "text-brand")}>{ORG_ROLE_LABEL[role]}</dt>
                    <dd className="text-muted-foreground">{ORG_ROLE_DESCRIPTION[role]}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-xs text-muted-foreground">An organization always keeps at least one owner.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
