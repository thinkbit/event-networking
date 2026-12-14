import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ErrorBlock } from "@/components/error-block";
import { EventPicker } from "@/components/event-picker";
import { InterestsTabs } from "@/components/interests/interests-tabs";
import { QuestionEditor } from "@/components/interests/question-editor";
import { Page, PageHeader } from "@/components/page/page";
import { Section } from "@/components/page/section";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { requireOrganizer } from "@/lib/auth/session";
import { questionsWithoutOptions } from "@/lib/domain/onboarding";
import { getManagedEventContext } from "@/lib/interests/context";
import { loadOnboardingQuestions } from "@/lib/interests/onboarding";
import { loadEventTags } from "@/lib/interests/tags";

export const metadata: Metadata = { title: "Onboarding questions" };

/**
 * NET-03-5: the questions attendees answer after joining, before they see recommendations. Each
 * answer maps to one of the event's tags, which the attendee gets as an interest. Any org role of
 * the event may edit (RLS: can_manage_event), the same as tags and groups.
 */
export default async function QuestionsPage({ searchParams }: PageProps<"/organize/interests/questions">) {
  const user = await requireOrganizer();
  const params = await searchParams;
  const { events, eventId } = await getManagedEventContext(user.id, typeof params.event === "string" ? params.event : null);

  if (!eventId) {
    return (
      <Page>
        <PageHeader title="Onboarding questions" />
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          description="Create an event first, then add the questions attendees answer after joining."
          action={
            <Button asChild variant="outline">
              <Link href="/organize/events">Go to events</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const current = events.find((e) => e.id === eventId);
  const [{ questions, error }, tags] = await Promise.all([loadOnboardingQuestions(eventId), loadEventTags(eventId)]);
  const withoutAnswers = questionsWithoutOptions(questions);

  return (
    <Page>
      <PageHeader
        title="Onboarding questions"
        description={
          <>
            Questions attendees of <span className="font-medium text-foreground">{current?.name}</span> answer after
            joining, before they see recommendations. Each answer adds one of your tags as an interest, so it counts in
            matching.
          </>
        }
        actions={<EventPicker events={events} selectedId={eventId} action="/organize/interests/questions" />}
      />
      <InterestsTabs current="questions" eventId={eventId} />

      {error || tags.error ? (
        <ErrorBlock
          title="Could not load the questions"
          description="Something went wrong while loading this event's questions and tags. Refresh the page to try again."
        />
      ) : (
        <Section
          title="Questions"
          description="Single choice: attendees pick one answer. Multiple choice: they pick any number. Attendees change their answers later on their profile."
          contentClassName="space-y-4"
        >
          {withoutAnswers.length > 0 && (
            <Notice variant="warning" title={`${withoutAnswers.length} ${withoutAnswers.length === 1 ? "question has" : "questions have"} no answers`}>
              Attendees only see questions with at least one answer to pick.
            </Notice>
          )}
          <QuestionEditor eventId={eventId} questions={questions} categories={tags.categories} />
        </Section>
      )}
    </Page>
  );
}
