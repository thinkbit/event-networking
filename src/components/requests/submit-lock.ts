"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * A lock for one form submit at a time. Pure, so the rule is unit-tested; `useSubmitLock` wires it
 * to a form.
 */
export function createSubmitLock() {
  let locked = false;
  return {
    /** True (and locks) when nothing is running; false when a submit is already on its way. */
    tryLock(): boolean {
      if (locked) return false;
      locked = true;
      return true;
    },
    release(): void {
      locked = false;
    },
    isLocked(): boolean {
      return locked;
    },
  };
}

/**
 * Stops a second submit while the first one runs (NET-06-4: Accept and Decline cannot be clicked
 * twice). `pending` from useActionState only turns true after React re-renders, so a fast double
 * click or a second Enter could post the action again before the button is disabled; this closes
 * that gap. Pass the form's (or forms') pending flag: the lock opens again once the action has
 * answered, so the person can try again after an error. After a success the page redirects.
 *
 * Use as `<form action={action} onSubmit={onSubmit}>`; React does not run a form action whose
 * submit event was cancelled.
 */
export function useSubmitLock(pending: boolean): (event: React.FormEvent<HTMLFormElement>) => void {
  const [lock] = useState(createSubmitLock);

  useEffect(() => {
    if (!pending) lock.release();
  }, [pending, lock]);

  return useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      if (!lock.tryLock()) event.preventDefault();
    },
    [lock],
  );
}
