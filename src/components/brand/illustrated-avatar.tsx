import { useId } from "react";

import { cn } from "@/lib/utils";

/*
 * Illustrated avatars (UI.md "Brand"): a simple drawn person, picked from a seed (the person's id)
 * so the same person always gets the same drawing. Drawings, not photos: no personal data. Every
 * colour is a theme token (globals.css --avatar-*), written out in full so Tailwind generates it.
 */
const SKIN = [
  "fill-avatar-skin-1",
  "fill-avatar-skin-2",
  "fill-avatar-skin-3",
  "fill-avatar-skin-4",
  "fill-avatar-skin-5",
  "fill-avatar-skin-6",
];
const HAIR = [
  "fill-avatar-hair-1",
  "fill-avatar-hair-2",
  "fill-avatar-hair-3",
  "fill-avatar-hair-4",
  "fill-avatar-hair-5",
  "fill-avatar-hair-6",
];
const SHIRT = [
  "fill-brand",
  "fill-accent-green",
  "fill-accent-violet",
  "fill-neutral-ink",
  "fill-brand-ink",
  "fill-accent-green-ink",
];
const BACKDROP = ["fill-brand-tint", "fill-accent-green-tint", "fill-accent-violet-tint", "fill-neutral-tint"];

/** A small stable hash (FNV-1a) so a string seed picks the same drawing on server and client. */
export function avatarSeed(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function IllustratedAvatar({ seed, className }: { seed: string; className?: string }) {
  const clip = useId();
  const n = avatarSeed(seed);
  const hair = HAIR[(n * 7) % 6];
  const style = n % 3;
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" className={cn("size-full", className)}>
      <defs>
        <clipPath id={clip}>
          <circle cx="32" cy="32" r="32" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect width="64" height="64" className={BACKDROP[(n * 3) % 4]} />
        {style === 1 ? (
          <path
            d="M19 30c0-10 5-17 13-17s13 7 13 17v13c-3-1-5-6-5-9-2 2-5 3-8 3s-6-1-8-3c0 3-2 8-5 9z"
            className={hair}
          />
        ) : null}
        <path d="M9 66c1-13 11-20 23-20s22 7 23 20z" className={SHIRT[(n * 5) % 6]} />
        <rect x="28" y="38" width="8" height="9" rx="3" className={SKIN[n % 6]} />
        <circle cx="32" cy="30" r="11.5" className={SKIN[n % 6]} />
        {style === 2 ? (
          <path d="M21 26c1-7 5.5-11 11-11s10 4 11 11c-2-2-5-3-7-3-3 0-5 2-8 2-3 0-5-1-7 1z" className={hair} />
        ) : (
          <path
            d="M20.5 28c.5-8 5.5-13 11.5-13s11 5 11.5 13c-3-4-7-6.5-11.5-6.5S23.5 24 20.5 28z"
            className={hair}
          />
        )}
        {n % 4 === 3 ? (
          <g fill="none" strokeWidth="1.4" className="stroke-avatar-line">
            <circle cx="27.5" cy="30" r="3.2" />
            <circle cx="36.5" cy="30" r="3.2" />
            <path d="M30.7 30h2.6" />
          </g>
        ) : null}
      </g>
    </svg>
  );
}
