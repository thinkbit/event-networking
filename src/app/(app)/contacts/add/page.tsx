import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { AddContactForm } from "@/components/contacts/add-contact-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
    <div className="mx-auto max-w-md space-y-4">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/contacts">
          <ArrowLeft aria-hidden="true" />
          My contacts
        </Link>
      </Button>
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl">{defaultCode ? "Save this contact?" : "Add a contact"}</h1>
          </CardTitle>
          <CardDescription>
            {defaultCode
              ? "You scanned a badge. Press Save contact to add this person to My contacts."
              : "Enter the badge code you were given, or paste the link from their badge page."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AddContactForm defaultCode={defaultCode} />
        </CardContent>
      </Card>
    </div>
  );
}
