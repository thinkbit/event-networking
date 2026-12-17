import { describe, expect, it } from "vitest";

import { createSubmitLock } from "./submit-lock";

describe("createSubmitLock (NET-06-4: Accept and Decline cannot be clicked twice)", () => {
  it("lets the first submit through and refuses the second one while it runs", () => {
    const lock = createSubmitLock();
    expect(lock.isLocked()).toBe(false);
    expect(lock.tryLock()).toBe(true);
    expect(lock.isLocked()).toBe(true);
    expect(lock.tryLock()).toBe(false);
    expect(lock.tryLock()).toBe(false);
  });

  it("opens again once the action has answered, so a failed answer can be tried again", () => {
    const lock = createSubmitLock();
    lock.tryLock();
    lock.release();
    expect(lock.isLocked()).toBe(false);
    expect(lock.tryLock()).toBe(true);
  });

  it("is separate for each form", () => {
    const accept = createSubmitLock();
    const cancel = createSubmitLock();
    accept.tryLock();
    expect(cancel.tryLock()).toBe(true);
  });
});
