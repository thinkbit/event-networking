import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, ListChecks } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { OnboardingForm } from "@/components/interests/onboarding-form";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { getActiveAttendance } from "@/lib/attendee/attendance";
import { answerableQuestions } from "@/lib/domain/onboarding";
import { loadMyOnboarding } from "@/lib/interests/onboarding";
import { loadEventTags } from "@/lib/interests/tags";

export const metadata: Metadata = { title: "A few questions" };

/**
 * NET-03-5: the event's onboarding questions, shown after joining and before recommendations
 * (the recommendations page sends people here while onboardingPending() is true). Each answer
 * adds an interest, so it counts in matching. Answers can be changed later on /profile.
 */
export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  const { active } = await getActiveAttendance();
  const { joined } = await searchParams;

  if (!active) {
    return (
      <Page width="form">
        <PageHeader title="A few questions" />
        <EmptyState
          icon={CalendarDays}
          title="Join an event first"
          description="The organizer's questions belong to an event. Enter a join code or open your invite to get started."
          action={
            <Button asChild>
              <Link href="/">Join an event</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const { event, attendeeId } = active;
  const [onboarding, { categories }] = await Promise.all([loadMyOnboarding(event.id, attendeeId), loadEventTags(event.id)]);
  const tagNames = Object.fromEntries(categories.flatMap((c) => c.tags.map((t) => [t.id, t.name])));
  const questions = answerableQuestions(onboarding.questions);

  return (
    <Page width="form">
      <PageHeader
        title="A few questions"
        description={`${event.name} · Your answers help us suggest the right people to meet.`}
      />

      {joined === "new" && <Notice variant="success">You joined {event.name}. Answer these first, then see who to meet.</Notice>}

      {onboarding.error ? (
        <ErrorBlock
          title="Could not load the questions"
          description="Something went wrong while loading this event's questions. Refresh the page to try again."
        />
      ) : questions.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          title="No questions for this event"
          description="The organizer has not added any questions. Pick your interests on your profile instead."
          action={
            <Button asChild variant="outline">
              <Link href="/recommendations">See recommendations</Link>
            </Button>
          }
        />
      ) : (
        <Section
          title="Your answers"
          description={
            onboarding.submitted
              ? "You can change your answers here or on your profile at any time."
              : "Required questions must be answered before you see recommendations."
          }
        >
          <OnboardingForm
            eventId={event.id}
            questions={questions}
            initial={onboarding.answers}
            tagNames={tagNames}
            mode="onboarding"
          />
        </Section>
      )}
    </Page>
  );
}
