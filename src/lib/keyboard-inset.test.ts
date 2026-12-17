import { describe, expect, it } from "vitest";

import { keyboardInset, revealOffset } from "./keyboard-inset";

describe("keyboardInset (NET-07-4)", () => {
  it("is 0 without a keyboard, and when the browser already shrank the page (resizes-content)", () => {
    expect(keyboardInset({ layoutHeight: 667, visualHeight: 667, visualOffsetTop: 0, scale: 1 })).toBe(0);
    // Chrome on Android with interactive-widget=resizes-content: both heights shrink together.
    expect(keyboardInset({ layoutHeight: 367, visualHeight: 367, visualOffsetTop: 0, scale: 1 })).toBe(0);
  });

  it("is the covered part when only the visible part shrank (Safari on iOS)", () => {
    expect(keyboardInset({ layoutHeight: 667, visualHeight: 361, visualOffsetTop: 0, scale: 1 })).toBe(306);
    // The visible part was also scrolled down inside the page: less of the bottom is covered.
    expect(keyboardInset({ layoutHeight: 667, visualHeight: 361, visualOffsetTop: 100, scale: 1 })).toBe(206);
    expect(keyboardInset({ layoutHeight: 667, visualHeight: 361.4, visualOffsetTop: 0, scale: 1 })).toBe(306);
  });

  it("never lifts while zoomed in, never goes below 0, and ignores unreadable values", () => {
    expect(keyboardInset({ layoutHeight: 667, visualHeight: 333, visualOffsetTop: 0, scale: 2 })).toBe(0);
    expect(keyboardInset({ layoutHeight: 667, visualHeight: 667, visualOffsetTop: 40, scale: 1 })).toBe(0);
    expect(keyboardInset({ layoutHeight: Number.NaN, visualHeight: 300, visualOffsetTop: 0, scale: 1 })).toBe(0);
    expect(keyboardInset({ layoutHeight: 667, visualHeight: 300, visualOffsetTop: 0, scale: Number.POSITIVE_INFINITY })).toBe(0);
  });
});

describe("revealOffset (NET-07-4)", () => {
  it("scrolls down by how far the conversation area goes below the visible part", () => {
    // 375x367 after the keyboard opened, page at the top: the area ends at 538 px.
    expect(revealOffset(538, 367, 0)).toBe(171);
    // Safari: the page keeps its 667 px, the keyboard covers 306 px of it.
    expect(revealOffset(538, 667, 306)).toBe(177);
  });

  it("does nothing when the area already ends on screen (a desktop, or a page scrolled down)", () => {
    expect(revealOffset(865, 900, 0)).toBe(0);
    expect(revealOffset(367, 367, 0)).toBe(0);
    expect(revealOffset(368, 367, 0)).toBe(0); // a pixel of rounding is not worth a scroll
  });

  it("ignores unreadable values and a negative inset", () => {
    expect(revealOffset(Number.NaN, 367, 0)).toBe(0);
    expect(revealOffset(538, 367, -50)).toBe(171);
  });
});
