/**
 * How many CSS px of the page's bottom edge the on-screen keyboard covers (NET-07-4).
 *
 * The conversation page asks for `interactive-widget=resizes-content`, so Chrome on Android shrinks
 * the whole page when the keyboard opens and this is 0. Browsers that ignore it (Safari on iOS) keep
 * the page height and only shrink the visible part (window.visualViewport): the difference is the
 * keyboard, and the message box is lifted by it so it stays visible. While the page is zoomed in, the
 * visible part is smaller for another reason, so nothing is lifted then.
 */
export type ViewportSize = {
  /** window.innerHeight: the page's own height. */
  layoutHeight: number;
  /** visualViewport.height: the part that is visible. */
  visualHeight: number;
  /** visualViewport.offsetTop: how far the visible part is scrolled down inside the page. */
  visualOffsetTop: number;
  /** visualViewport.scale: 1 unless the person zoomed in. */
  scale: number;
};

export function keyboardInset({ layoutHeight, visualHeight, visualOffsetTop, scale }: ViewportSize): number {
  if (![layoutHeight, visualHeight, visualOffsetTop, scale].every(Number.isFinite)) return 0;
  if (Math.abs(scale - 1) > 0.01) return 0;
  const covered = Math.round(layoutHeight - visualHeight - visualOffsetTop);
  return covered > 0 ? covered : 0;
}

/**
 * How far to scroll the page down so the conversation area ends just above the keyboard (NET-07-4).
 * The composer sticks to the bottom of the screen; when the page is not scrolled down (a phone just
 * opened the keyboard at the top of the page), it would cover the messages, and a long draft would
 * push it under the page header. Scrolling the area's bottom (`areaBottom`, from
 * getBoundingClientRect) to the visible bottom puts the composer in its own place, under the
 * messages. 0 when it is already there or higher.
 */
export function revealOffset(areaBottom: number, layoutHeight: number, inset: number): number {
  if (![areaBottom, layoutHeight, inset].every(Number.isFinite)) return 0;
  const offset = Math.round(areaBottom - (layoutHeight - Math.max(0, inset)));
  return offset > 1 ? offset : 0;
}
