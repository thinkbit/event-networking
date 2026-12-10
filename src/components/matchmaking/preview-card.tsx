import { Star } from "lucide-react";

import { PersonCard } from "@/components/directory/person-card";
import { ReasonList } from "@/components/recommendations/reason-list";
import { Badge } from "@/components/ui/badge";
import type { RecommendedPerson } from "@/lib/domain/recommendations";

/**
 * One person in an organizer's preview: the same name, reasons and Featured label the attendee sees,
 * plus the score. No Save or Skip (the preview changes nothing) and no photo (organizers do not need
 * the attendee's storage access to read it).
 */
export function PreviewCard({ person, rank, groupName }: { person: RecommendedPerson; rank: number; groupName: string | null }) {
  return (
    <PersonCard
      id={person.id}
      name={person.name}
      jobTitle={person.jobTitle}
      company={person.company}
      groupName={groupName}
      photoUrl={null}
      isSelf={false}
      tags={
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">#{rank}</Badge>
            {person.featured && (
              <Badge variant="secondary">
                <Star aria-hidden="true" />
                Featured
              </Badge>
            )}
            <span className="text-sm text-muted-foreground">Score {person.score}</span>
          </div>
          <ReasonList name={person.name} reasons={person.reasons} featured={person.featured} />
        </div>
      }
    />
  );
}
