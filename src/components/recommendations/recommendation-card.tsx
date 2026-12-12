import Link from "next/link";
import { Handshake, Star } from "lucide-react";

import { PersonCard } from "@/components/directory/person-card";
import { ReasonList } from "@/components/recommendations/reason-list";
import { RecommendationActions } from "@/components/recommendations/recommendation-actions";
import { TOUCH_TARGET } from "@/components/recommendations/styles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { RecommendedPerson } from "@/lib/domain/recommendations";

type Props = {
  person: RecommendedPerson;
  eventId: string;
  /** "recommended": Save and Skip. "saved": Request meeting and Unsave. */
  mode: "recommended" | "saved";
  groupName: string | null;
  photoUrl: string | null;
  /** Saved mode only: whether the database lets the caller request a meeting right now. */
  canRequest?: boolean;
};

/** One person with the reasons they match and their actions. Used by both /recommendations and Saved. */
export function RecommendationCard({ person, eventId, mode, groupName, photoUrl, canRequest = false }: Props) {
  const whyNotId = `why-no-request-${person.id}`;
  return (
    <PersonCard
      id={person.id}
      name={person.name}
      jobTitle={person.jobTitle}
      company={person.company}
      groupName={groupName}
      photoUrl={photoUrl}
      isSelf={false}
      tags={
        <div className="space-y-3">
          {person.featured && (
            <Badge variant="secondary">
              <Star aria-hidden="true" />
              Featured
            </Badge>
          )}
          <ReasonList name={person.name} reasons={person.reasons} featured={person.featured} />
          {/* z-10 keeps the buttons above the card's click-through profile link. */}
          <div className="relative z-10 flex flex-wrap items-center gap-2">
            {mode === "saved" &&
              (canRequest ? (
                <Button asChild size="sm" className={TOUCH_TARGET}>
                  <Link href={`/requests?to=${person.id}`} aria-label={`Request meeting with ${person.name}`}>
                    <Handshake aria-hidden="true" />
                    Request meeting
                  </Link>
                </Button>
              ) : (
                <>
                  <Button size="sm" className={TOUCH_TARGET} disabled aria-describedby={whyNotId}>
                    <Handshake aria-hidden="true" />
                    Request meeting
                  </Button>
                  <p id={whyNotId} className="basis-full text-xs text-muted-foreground">
                    Not available right now: the event is not open, or your groups cannot request meetings with each other.
                  </p>
                </>
              ))}
            <RecommendationActions
              eventId={eventId}
              personId={person.id}
              personName={person.name}
              mode={mode === "saved" ? "saved" : "recommended"}
            />
          </div>
        </div>
      }
    />
  );
}
