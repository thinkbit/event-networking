"use client";

import { useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ListChecks, Pencil, Plus, Trash2, X } from "lucide-react";

import {
  addOption,
  createQuestion,
  deleteOption,
  deleteQuestion,
  moveQuestion,
  updateQuestion,
} from "@/app/(app)/organize/interests/questions/actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { Field } from "@/components/forms/form";
import { TagKindIcon } from "@/components/interests/tag-kind";
import { useAction } from "@/components/interests/tag-manager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ACTIONS } from "@/config/copy";
import {
  MAX_OPTIONS_PER_QUESTION,
  ONBOARDING_KIND_LABELS,
  ONBOARDING_KINDS,
  OPTION_LABEL_MAX,
  PROMPT_MAX,
  type OnboardingQuestion,
} from "@/lib/domain/onboarding";
import type { CategoryView } from "@/lib/interests/tags";
import type { OnboardingQuestionKind } from "@/lib/supabase/types";

type QuestionEditorProps = {
  eventId: string;
  questions: OnboardingQuestion[];
  categories: CategoryView[];
};

/**
 * Organizer editor for onboarding questions (NET-03-5): add, edit, reorder and delete questions
 * (single or multiple choice, required or optional), and give each one answers, each mapped to
 * one of the event's tags.
 */
export function QuestionEditor({ eventId, questions, categories }: QuestionEditorProps) {
  const tagNames = new Map(categories.flatMap((c) => c.tags.map((t) => [t.id, t.name] as const)));
  const hasTags = categories.some((c) => c.tags.some((t) => !t.archived));

  return (
    <div className="space-y-6">
      {questions.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          headingLevel="h3"
          title="No questions yet"
          description="Attendees answer these after joining, before they see recommendations. Each answer adds one of your tags as an interest, so it counts in matching."
        />
      ) : (
        <ol className="space-y-4" aria-label="Onboarding questions">
          {questions.map((question, index) => (
            <QuestionCard
              key={question.id}
              question={question}
              position={index + 1}
              isFirst={index === 0}
              isLast={index === questions.length - 1}
              categories={categories}
              tagNames={tagNames}
            />
          ))}
        </ol>
      )}
      {hasTags ? (
        <NewQuestionForm eventId={eventId} />
      ) : (
        <p className="text-sm text-muted-foreground">Add tags first: every answer maps to one of the event&apos;s tags.</p>
      )}
    </div>
  );
}

function QuestionFields({
  idPrefix,
  prompt,
  kind,
  required,
  onChange,
}: {
  idPrefix: string;
  prompt: string;
  kind: OnboardingQuestionKind;
  required: boolean;
  onChange: (next: { prompt: string; kind: OnboardingQuestionKind; required: boolean }) => void;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_12rem]">
      <Field id={`${idPrefix}-prompt`} label="Question">
        <Input
          value={prompt}
          maxLength={PROMPT_MAX}
          placeholder="e.g. What brings you to the event?"
          required
          onChange={(e) => onChange({ prompt: e.target.value, kind, required })}
        />
      </Field>
      <Field id={`${idPrefix}-kind`} label="Answers">
        <NativeSelect value={kind} onChange={(e) => onChange({ prompt, kind: e.target.value as OnboardingQuestionKind, required })}>
          {ONBOARDING_KINDS.map((k) => (
            <option key={k} value={k}>
              {ONBOARDING_KIND_LABELS[k].title}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm md:col-span-2 md:min-h-0">
        <input
          type="checkbox"
          className="size-4 accent-(--brand)"
          checked={required}
          onChange={(e) => onChange({ prompt, kind, required: e.target.checked })}
        />
        Required: attendees must answer it before they see recommendations
      </label>
    </div>
  );
}

function NewQuestionForm({ eventId }: { eventId: string }) {
  const [value, setValue] = useState<{ prompt: string; kind: OnboardingQuestionKind; required: boolean }>({
    prompt: "",
    kind: "single",
    required: false,
  });
  const { pending, run } = useAction();
  const headingId = useId();

  return (
    <form
      aria-labelledby={headingId}
      className="space-y-3 rounded-xl border border-dashed p-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => createQuestion({ eventId, ...value }), () => setValue({ prompt: "", kind: "single", required: false }));
      }}
    >
      <h3 id={headingId} className="text-sm font-medium">
        New question
      </h3>
      <QuestionFields idPrefix="new-question" {...value} onChange={setValue} />
      <Button type="submit" variant="secondary" disabled={pending || value.prompt.trim() === ""}>
        <Plus aria-hidden="true" />
        {pending ? ACTIONS.adding : "Add question"}
      </Button>
    </form>
  );
}

function QuestionCard({
  question,
  position,
  isFirst,
  isLast,
  categories,
  tagNames,
}: {
  question: OnboardingQuestion;
  position: number;
  isFirst: boolean;
  isLast: boolean;
  categories: CategoryView[];
  tagNames: Map<string, string>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState({ prompt: question.prompt, kind: question.kind, required: question.required });
  const { pending, run } = useAction();
  const editButton = useRef<HTMLButtonElement>(null);
  const headingId = `question-${question.id}-heading`;

  function stopEditing() {
    setEditing(false);
    // Put keyboard focus back where it was before the form opened.
    requestAnimationFrame(() => editButton.current?.focus());
  }

  return (
    <li className="space-y-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1 space-y-2">
          <h3 id={headingId} className="font-medium break-words">
            <span className="sr-only">Question {position}: </span>
            {question.prompt}
          </h3>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">{ONBOARDING_KIND_LABELS[question.kind].title}</Badge>
            <Badge variant={question.required ? "default" : "outline"}>{question.required ? "Required" : "Optional"}</Badge>
            {question.options.length === 0 && <Badge variant="outline">No answers yet: attendees do not see it</Badge>}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            ref={editButton}
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit question ${question.prompt}`}
            aria-expanded={editing}
            onClick={() => {
              setValue({ prompt: question.prompt, kind: question.kind, required: question.required });
              setEditing(true);
            }}
          >
            <Pencil aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Move question ${question.prompt} up`}
            disabled={isFirst || pending}
            onClick={() => run(() => moveQuestion({ id: question.id, direction: "up" }))}
          >
            <ArrowUp aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Move question ${question.prompt} down`}
            disabled={isLast || pending}
            onClick={() => run(() => moveQuestion({ id: question.id, direction: "down" }))}
          >
            <ArrowDown aria-hidden="true" />
          </Button>
          <ConfirmDialog
            trigger={
              <Button variant="ghost" size="icon-sm" aria-label={`Delete question ${question.prompt}`} disabled={pending}>
                <Trash2 aria-hidden="true" />
              </Button>
            }
            title="Delete this question?"
            description="Its answers and everyone's replies to it are removed. Interests people already got from it stay on their profiles. This cannot be undone."
            confirmLabel={ACTIONS.delete}
            pendingLabel={ACTIONS.deleting}
            pending={pending}
            onConfirm={() => run(() => deleteQuestion({ id: question.id }))}
          />
        </div>
      </div>

      {editing && (
        <form
          aria-label={`Edit question ${question.prompt}`}
          className="space-y-3 rounded-lg border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => updateQuestion({ id: question.id, ...value }), stopEditing);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") stopEditing();
          }}
        >
          <QuestionFields idPrefix={`edit-${question.id}`} {...value} onChange={setValue} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={pending || value.prompt.trim() === ""}>
              {pending ? ACTIONS.saving : ACTIONS.save}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={stopEditing}>
              {ACTIONS.cancel}
            </Button>
          </div>
        </form>
      )}

      <div className="space-y-2">
        <h4 className="text-sm font-medium">Answers</h4>
        {question.options.length > 0 ? (
          <ul className="divide-y rounded-md border" aria-label={`Answers to ${question.prompt}`}>
            {question.options.map((option) => (
              <li key={option.id} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm break-words">{option.label}</p>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <TagKindIcon kind="interest" />
                    <span>Interest: {tagNames.get(option.tagId) ?? "unknown tag"}</span>
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove answer ${option.label}`}
                  disabled={pending}
                  onClick={() => run(() => deleteOption({ id: option.id }))}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Add at least one answer, or attendees will not see this question.</p>
        )}
        {question.options.length < MAX_OPTIONS_PER_QUESTION && (
          <AddOptionForm question={question} categories={categories} />
        )}
      </div>
    </li>
  );
}

function AddOptionForm({ question, categories }: { question: OnboardingQuestion; categories: CategoryView[] }) {
  const [tagId, setTagId] = useState("");
  const [label, setLabel] = useState("");
  const { pending, run } = useAction();
  const used = new Set(question.options.map((o) => o.tagId));
  const groups = categories
    .map((c) => ({ ...c, tags: c.tags.filter((t) => !t.archived && !used.has(t.id)) }))
    .filter((c) => c.tags.length > 0);
  const prefix = `option-${question.id}`;

  if (groups.length === 0) {
    return <p className="text-sm text-muted-foreground">Every tag of the event is already an answer here.</p>;
  }

  return (
    <form
      aria-label={`Add an answer to ${question.prompt}`}
      className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addOption({ questionId: question.id, tagId, label }),
          () => {
            setTagId("");
            setLabel("");
          },
        );
      }}
    >
      <Field id={`${prefix}-tag`} label="Tag it adds">
        <NativeSelect value={tagId} required onChange={(e) => setTagId(e.target.value)}>
          <option value="">Pick a tag</option>
          {groups.map((c) => (
            <optgroup key={c.id} label={c.name}>
              {c.tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          ))}
        </NativeSelect>
      </Field>
      <Field id={`${prefix}-label`} label="Answer text" optional>
        <Input value={label} maxLength={OPTION_LABEL_MAX} placeholder="The tag's name" onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending || tagId === ""}>
        <Plus aria-hidden="true" />
        {pending ? ACTIONS.adding : "Add answer"}
      </Button>
    </form>
  );
}
