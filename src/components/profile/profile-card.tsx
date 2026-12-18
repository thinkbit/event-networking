import { Briefcase, ExternalLink } from "lucide-react";

import { CompanyLogo } from "@/components/brand/company-badge";

import { PersonAvatar } from "@/components/brand/person-avatar";
import type { ProfileLink } from "@/lib/domain/profile-input";

type ProfileCardProps = {
  name: string;
  jobTitle: string | null;
  company: string | null;
  bio: string | null;
  links: ProfileLink[];
  photoUrl: string | null;
  /** Picks the illustrated avatar when there is no photo (the attendee id); defaults to the name. */
  seed?: string;
  /** Heading level of the name: "h1" when the card is the page's main content, else "h3". */
  headingLevel?: "h1" | "h2" | "h3";
};

/** How the profile looks (the saved values). Links are rendered only for http(s) URLs. */
export function ProfileCard({ name, jobTitle, company, bio, links, photoUrl, seed, headingLevel: Heading = "h3" }: ProfileCardProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <PersonAvatar
          seed={seed ?? name}
          src={photoUrl}
          alt={`Photo of ${name}`}
          className="size-20"
          fallbackProps={{ role: "img", "aria-label": `No photo yet for ${name}` }}
        />
        <div className="min-w-0">
          <Heading className="text-xl font-semibold break-words">{name}</Heading>
          {jobTitle && (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Briefcase aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="break-words">{jobTitle}</span>
            </p>
          )}
          {company && (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <CompanyLogo name={company} />
              <span className="break-words">{company}</span>
            </p>
          )}
        </div>
      </div>

      {bio ? (
        <p className="text-sm break-words whitespace-pre-line">{bio}</p>
      ) : (
        <p className="text-sm text-muted-foreground">No bio yet.</p>
      )}

      {links.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {links.map((link, index) => (
            <li key={`${link.url}-${index}`}>
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-sm text-brand outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                {link.label}
                <ExternalLink aria-hidden="true" className="size-3" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
