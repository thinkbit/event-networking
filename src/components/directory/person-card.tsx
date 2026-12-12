import type { ReactNode } from "react";
import Link from "next/link";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { initials } from "@/lib/format";

type PersonCardProps = {
  id: string;
  name: string;
  jobTitle: string | null;
  company: string | null;
  groupName: string | null;
  photoUrl: string | null;
  isSelf: boolean;
  /** Tag chips (NET-03-1), rendered under the name when given. */
  tags?: ReactNode;
};

/** One person in the directory: photo, name, title, company. Never shows an email address. */
export function PersonCard({
  id,
  name,
  jobTitle,
  company,
  groupName,
  photoUrl,
  isSelf,
  tags,
}: PersonCardProps) {
  const subtitle = [jobTitle, company].filter(Boolean).join(" · ");
  return (
    <li className="relative flex items-center gap-3 rounded-xl border bg-card p-4 transition-colors focus-within:ring-[3px] focus-within:ring-ring/50 hover:bg-accent/40">
      <Avatar className="size-14 text-base">
        {photoUrl && <AvatarImage src={photoUrl} alt="" />}
        <AvatarFallback aria-hidden="true">{initials(name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <h2 className="font-medium break-words">
          {/* The whole card is clickable through this link's ::after overlay. */}
          <Link
            href={`/directory/${id}`}
            className="outline-none after:absolute after:inset-0 after:content-['']"
          >
            {name}
            <span className="sr-only">, view profile</span>
          </Link>
        </h2>
        {subtitle && (
          <p className="text-sm break-words text-muted-foreground">
            {subtitle}
          </p>
        )}
        {(groupName || isSelf) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {isSelf && <Badge>You</Badge>}
            {groupName && <Badge variant="outline">{groupName}</Badge>}
          </div>
        )}
        {tags && <div className="mt-2">{tags}</div>}
      </div>
    </li>
  );
}
