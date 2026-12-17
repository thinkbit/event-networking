import type { Metadata } from "next";

import { AddContactForm } from "@/components/contacts/add-contact-form";
import { Page, PageHeader } from "@/components/page/page";
import { Card, CardContent } from "@/components/ui/card";
import { extractBadgeCode } from "@/lib/domain/contacts";

export const metadata: Metadata = { title: "Add contact" };

/**
 * Save someone by their badge code. A badge QR links here with `?code=<code>`; the code is only
 * pre-filled (validated first, so an odd value is simply ignored). Nothing is saved until the person
 * presses "Save contact", so opening a link can never add anybody by itself.
 */
export default async function AddContactPage({ searchParams }: PageProps<"/contacts/add">) {
  const { code } = await searchParams;
  const defaultCode = typeof code === "string" ? (extractBadgeCode(code) ?? "") : "";

  return (
    <Page width="card">
      <PageHeader
        title={defaultCode ? "Save this contact?" : "Add a contact"}
        breadcrumbs={[{ label: "My contacts", href: "/contacts" }, { label: "Add contact" }]}
        description={
          defaultCode
            ? "You scanned a badge. Press Save contact to add this person to My contacts."
            : "Enter the badge code you were given, or paste the link from their badge page."
        }
      />
      <Card>
        <CardContent>
          <AddContactForm defaultCode={defaultCode} />
        </CardContent>
      </Card>
    </Page>
  );
}
