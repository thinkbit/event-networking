import type { ReactNode } from "react";
import Link from "next/link";

import { CompanyBadge } from "@/components/brand/company-badge";
import { groupStyle } from "@/components/brand/group-style";
import { PersonAvatar } from "@/components/brand/person-avatar";
import { TONE_CLASSES } from "@/components/brand/icon-chip";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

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
  const group = groupName ? groupStyle(groupName) : null;
  const GroupIcon = group?.icon;
  return (
    <li className="relative flex items-start gap-3.5 rounded-xl border bg-card p-4 shadow-xs transition-colors focus-within:ring-[3px] focus-within:ring-ring/50 hover:border-brand/40 hover:bg-accent/40">
      <div className="relative shrink-0">
        <PersonAvatar seed={id} src={photoUrl} className="size-14" />
        {group && GroupIcon && (
          // The group's icon on the avatar; the group badge below carries its name.
          <span
            aria-hidden="true"
            className={cn(
              "absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full ring-2 ring-card [&_svg]:size-3",
              TONE_CLASSES[group.tone],
            )}
          >
            <GroupIcon />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-bold break-words">
          {/* The whole card is clickable through this link's ::after overlay. */}
          <Link
            href={`/directory/${id}`}
            className="outline-none after:absolute after:inset-0 after:content-['']"
          >
            {name}
            <span className="sr-only">, view profile</span>
          </Link>
        </h2>
        {jobTitle && <p className="text-sm break-words text-muted-foreground">{jobTitle}</p>}
        {company && <CompanyBadge name={company} className="mt-1 text-sm font-semibold text-foreground" />}
        {(groupName || isSelf) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {isSelf && <Badge variant="blue">You</Badge>}
            {groupName && GroupIcon && group && (
              <Badge variant={group.tone}>
                <GroupIcon aria-hidden="true" />
                {groupName}
              </Badge>
            )}
          </div>
        )}
        {tags && <div className="mt-2">{tags}</div>}
      </div>
    </li>
  );
}
