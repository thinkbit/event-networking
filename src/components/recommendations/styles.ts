/**
 * Touch target size of every button and link in the matchmaking screens (NET-04-4): 44px tall on a
 * phone (WCAG 2.5.5 target size), the normal compact size from the `sm` breakpoint (640px) up.
 * tailwind-merge in `cn()` lets this win over the Button size's own height.
 */
export const TOUCH_TARGET = "h-11 sm:h-9";

/** Id of each matchmaking page's <h1>: where focus goes when the card that had it disappears. */
export const PAGE_TITLE_ID = "matchmaking-title";
