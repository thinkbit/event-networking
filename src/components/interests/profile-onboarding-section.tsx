import { ErrorBlock } from "@/components/error-block";
import { OnboardingForm } from "@/components/interests/onboarding-form";
import { Section } from "@/components/page/section";
import { Notice } from "@/components/ui/notice";
import { answerableQuestions } from "@/lib/domain/onboarding";
import { loadMyOnboarding } from "@/lib/interests/onboarding";
import { loadEventTags } from "@/lib/interests/tags";

type ProfileOnboardingSectionProps = { eventId: string; attendeeId: string };

/**
 * "Your answers" block of /profile (NET-03-5): the organizer's onboarding questions, to change the
 * answers later. Saving updates the interests the answers give. Nothing shows when the event has
 * no questions with answers to pick.
 */
export async function ProfileOnboardingSection({ eventId, attendeeId }: ProfileOnboardingSectionProps) {
  const [onboarding, { categories }] = await Promise.all([loadMyOnboarding(eventId, attendeeId), loadEventTags(eventId)]);

  if (onboarding.error) {
    return (
      <ErrorBlock
        title="Could not load your answers"
        description="Something went wrong while loading this event's questions. Refresh the page to try again."
      />
    );
  }

  const questions = answerableQuestions(onboarding.questions);
  if (questions.length === 0) return null;
  const tagNames = Object.fromEntries(categories.flatMap((c) => c.tags.map((t) => [t.id, t.name])));
  // A new key after every save, so the form starts from what was saved.
  const key = JSON.stringify(onboarding.answers);

  return (
    <Section
      id="answers"
      title="Your answers"
      description="The organizer's questions. Each answer adds an interest; changing an answer updates your interests."
      contentClassName="space-y-4"
    >
      {onboarding.pending && (
        <Notice variant="warning" title="Answer the questions to see recommendations">
          {onboarding.submitted
            ? "The organizer added a required question since you last answered."
            : "Recommendations open once you have saved your answers."}
        </Notice>
      )}
      <OnboardingForm
        key={key}
        eventId={eventId}
        questions={questions}
        initial={onboarding.answers}
        tagNames={tagNames}
        mode="profile"
      />
    </Section>
  );
}
