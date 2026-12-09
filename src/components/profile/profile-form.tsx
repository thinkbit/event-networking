"use client";

import { useActionState, useId, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { saveProfile, type ProfileFormState } from "@/app/(app)/profile/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PROFILE_LIMITS, charLength, normalizeNewlines, type ProfileLink } from "@/lib/domain/profile-input";

type ProfileFormProps = {
  attendeeId: string;
  initial: {
    name: string;
    jobTitle: string;
    company: string;
    bio: string;
    links: ProfileLink[];
  };
};

type LinkRow = { key: number; label: string; url: string };

const initialState: ProfileFormState = {};

/** Edit display name, job title, company, short bio and links for the current event. */
export function ProfileForm({ attendeeId, initial }: ProfileFormProps) {
  const [state, formAction, pending] = useActionState(saveProfile, initialState);
  const uid = useId();
  const nextKey = useRef(initial.links.length);

  // Controlled fields: React 19 resets uncontrolled fields after every form action, which would
  // wipe what the user typed after a validation error. The page remounts this form per event
  // (key = attendee id), so the initial values always belong to the current profile.
  const [name, setName] = useState(initial.name);
  const [jobTitle, setJobTitle] = useState(initial.jobTitle);
  const [company, setCompany] = useState(initial.company);
  const [bio, setBio] = useState(initial.bio);
  const [rows, setRows] = useState<LinkRow[]>(() => initial.links.map((link, key) => ({ key, ...link })));
  const bioLength = charLength(normalizeNewlines(bio));

  const updateRow = (key: number, patch: Partial<Pick<LinkRow, "label" | "url">>) =>
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const errors = state.errors ?? {};
  const fieldId = (name: string) => `${uid}-${name}`;
  const describedBy = (name: keyof typeof errors) => (errors[name] ? `${fieldId(name)}-error` : undefined);

  return (
    <form action={formAction} className="space-y-5" noValidate>
      <input type="hidden" name="attendeeId" value={attendeeId} />

      <div className="space-y-1.5">
        <Label htmlFor={fieldId("name")}>Display name</Label>
        <Input
          id={fieldId("name")}
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={PROFILE_LIMITS.name * 2}
          autoComplete="name"
          required
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={describedBy("name")}
        />
        <FieldError id={`${fieldId("name")}-error`} message={errors.name} />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={fieldId("jobTitle")}>Job title</Label>
          <Input
            id={fieldId("jobTitle")}
            name="jobTitle"
            value={jobTitle}
            onChange={(event) => setJobTitle(event.target.value)}
            maxLength={PROFILE_LIMITS.jobTitle * 2}
            autoComplete="organization-title"
            aria-invalid={errors.jobTitle ? true : undefined}
            aria-describedby={describedBy("jobTitle")}
          />
          <FieldError id={`${fieldId("jobTitle")}-error`} message={errors.jobTitle} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={fieldId("company")}>Company</Label>
          <Input
            id={fieldId("company")}
            name="company"
            value={company}
            onChange={(event) => setCompany(event.target.value)}
            maxLength={PROFILE_LIMITS.company * 2}
            autoComplete="organization"
            aria-invalid={errors.company ? true : undefined}
            aria-describedby={describedBy("company")}
          />
          <FieldError id={`${fieldId("company")}-error`} message={errors.company} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={fieldId("bio")}>Short bio</Label>
        <Textarea
          id={fieldId("bio")}
          name="bio"
          value={bio}
          rows={4}
          onChange={(event) => setBio(event.target.value)}
          aria-invalid={errors.bio || bioLength > PROFILE_LIMITS.bio ? true : undefined}
          aria-describedby={`${fieldId("bio")}-hint${errors.bio ? ` ${fieldId("bio")}-error` : ""}`}
        />
        <p
          id={`${fieldId("bio")}-hint`}
          className={bioLength > PROFILE_LIMITS.bio ? "text-xs text-destructive" : "text-xs text-muted-foreground"}
        >
          {bioLength}/{PROFILE_LIMITS.bio} characters. At least 20 characters count towards completeness.
        </p>
        <FieldError id={`${fieldId("bio")}-error`} message={errors.bio} />
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Links (website, LinkedIn, portfolio)</legend>
        {rows.length === 0 && <p className="text-sm text-muted-foreground">No links yet.</p>}
        {rows.map((row, index) => (
          <div key={row.key} className="grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[1fr_2fr_auto]">
            <div className="space-y-1.5">
              <Label htmlFor={`${fieldId("link-label")}-${row.key}`} className="text-xs text-muted-foreground">
                Label {index + 1}
              </Label>
              <Input
                id={`${fieldId("link-label")}-${row.key}`}
                name="linkLabel"
                value={row.label}
                onChange={(event) => updateRow(row.key, { label: event.target.value })}
                maxLength={PROFILE_LIMITS.linkLabel * 2}
                placeholder="Website"
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="sm:order-last"
              aria-label={`Remove link ${index + 1}`}
              onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
            >
              <Trash2 aria-hidden="true" />
            </Button>
            <div className="col-span-2 space-y-1.5 sm:col-span-1">
              <Label htmlFor={`${fieldId("link-url")}-${row.key}`} className="text-xs text-muted-foreground">
                Web address {index + 1}
              </Label>
              <Input
                id={`${fieldId("link-url")}-${row.key}`}
                name="linkUrl"
                type="text"
                inputMode="url"
                value={row.url}
                onChange={(event) => updateRow(row.key, { url: event.target.value })}
                maxLength={PROFILE_LIMITS.linkUrl}
                placeholder="https://example.ph"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
          </div>
        ))}
        <FieldError id={`${fieldId("links")}-error`} message={errors.links} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={rows.length >= PROFILE_LIMITS.maxLinks}
          onClick={() => setRows((current) => [...current, { key: nextKey.current++, label: "", url: "" }])}
        >
          <Plus aria-hidden="true" />
          Add link
        </Button>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save profile"}
        </Button>
        <div aria-live="polite" className="text-sm">
          {state.ok && !pending && <span className="text-brand">Profile saved.</span>}
          {state.error && <span className="text-destructive">{state.error}</span>}
        </div>
      </div>
    </form>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}
