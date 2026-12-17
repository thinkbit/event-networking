/**
 * The words the app uses for the same action everywhere (sentence case, no trailing period).
 * UI.md has the rules; src/lib/ui-guard.test.ts fails on off-list synonyms such as "Submit" or "Keep".
 *
 * - Save: `ACTIONS.save` ("Save changes") on a page with one form; "Save <thing>" ("Save profile")
 *   when several forms share a page.
 * - Cancel leaves a form or dialog without doing anything.
 * - Delete destroys a record for good; Remove takes something out of a list or off a person.
 */
export const ACTIONS = {
  save: "Save changes",
  saving: "Saving…",
  cancel: "Cancel",
  delete: "Delete",
  deleting: "Deleting…",
  remove: "Remove",
  removing: "Removing…",
  add: "Add",
  adding: "Adding…",
  create: "Create",
  creating: "Creating…",
  edit: "Edit",
  rename: "Rename",
  close: "Close",
  tryAgain: "Try again",
  clearFilters: "Clear filters",
  applyFilters: "Apply filters",
  search: "Search",
  previous: "Previous",
  next: "Next",
  switchEvent: "Switch event",
  backToHome: "Back to My events",
} as const;

/** Words that mean the same as one of the actions above. Use the action instead. */
export const DISCOURAGED_LABELS: Record<string, string> = {
  Submit: "Save changes (or the specific verb, e.g. Send report)",
  Discard: "Cancel",
  Keep: "Cancel",
  Retry: ACTIONS.tryAgain,
  Reload: ACTIONS.tryAgain,
  OK: "Done (or the specific verb)",
  Okay: "Done (or the specific verb)",
  Trash: ACTIONS.delete,
  Erase: ACTIONS.delete,
  Clear: ACTIONS.clearFilters,
  Reset: ACTIONS.clearFilters,
  "Go home": ACTIONS.backToHome,
  "Back to dashboard": ACTIONS.backToHome,
  "Confirm delete": ACTIONS.delete,
};
