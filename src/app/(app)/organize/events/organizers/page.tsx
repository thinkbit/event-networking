import type { Metadata } from "next";
import { AddOrganizerForm, OrganizerRowActions } from "@/components/events/organizer-forms";
import { FilterNav } from "@/components/filter-nav";
import { ItemList, ItemRow } from "@/components/item-list";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Badge } from "@/components/ui/badge";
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
    <Page>
      <PageHeader
        breadcrumbs={[{ label: "Events", href: "/organize/events" }, { label: "Organizers" }]}
        title="Organizers"
        description={`People who run ${org.orgName}'s events. You are ${ORG_ROLE_LABEL[org.role].toLowerCase()}.`}
      />

      {orgs.length > 1 && (
        <FilterNav
          label="Organizations"
          items={orgs.map((o) => ({
            key: o.orgId,
            label: o.orgName,
            href: `/organize/events/organizers?org=${o.orgId}`,
            active: o.orgId === org.orgId,
          }))}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Section variant="plain" id="organizers-heading" title={`Team (${organizers.length})`}>
          <ItemList label="Organizers">
            {organizers.map((person) => {
              const editable = canAssignOrgRole(org.role, person.role);
              return (
                <ItemRow key={person.id}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium">{person.name}</p>
                      <Badge variant={person.role === "owner" ? "default" : "outline"}>{ORG_ROLE_LABEL[person.role]}</Badge>
                    </div>
                    {person.email && <p className="truncate text-sm text-muted-foreground">{person.email}</p>}
                  </div>
                  {editable && <OrganizerRowActions roleId={person.id} name={person.name} role={person.role} roles={roles} />}
                </ItemRow>
              );
            })}
          </ItemList>
        </Section>

        <div className="space-y-6">
          {roles.length > 0 && (
            <Section
              title="Add an organizer"
              description={
                org.role === "owner" ? "Owners add owners, admins and staff." : "Admins add admins and staff; only owners add owners."
              }
            >
              <AddOrganizerForm orgId={org.orgId} roles={roles} />
            </Section>
          )}
          <Section title="Roles">
            <dl className="space-y-3 text-sm">
              {ORG_ROLES.map((role) => (
                <div key={role}>
                  <dt className={cn("font-medium", role === org.role && "text-brand")}>{ORG_ROLE_LABEL[role]}</dt>
                  <dd className="text-muted-foreground">{ORG_ROLE_DESCRIPTION[role]}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-muted-foreground">An organization always keeps at least one owner.</p>
          </Section>
        </div>
      </div>
    </Page>
  );
}
