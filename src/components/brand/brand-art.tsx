import { IllustratedAvatar } from "@/components/brand/illustrated-avatar";

/**
 * The sign-in panel's picture: attendees linked by the matches between them, and the confirmed
 * meeting that comes out of it. Drawn for the blue panel (--mark). Decorative.
 */
const PEOPLE = [
  { x: 70, y: 70, r: 24, seed: "art-a" },
  { x: 180, y: 38, r: 20, seed: "art-b" },
  { x: 292, y: 78, r: 26, seed: "art-c" },
  { x: 118, y: 158, r: 24, seed: "art-d" },
  { x: 250, y: 166, r: 22, seed: "art-e" },
];
const LINKS = [
  [0, 1],
  [1, 2],
  [0, 3],
  [2, 4],
  [1, 3],
];

export function BrandArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 300" aria-hidden="true" focusable="false" className={className}>
      <g strokeWidth="2.5" strokeLinecap="round" className="stroke-mark-foreground/45">
        {LINKS.map(([a, b]) => (
          <line key={`${a}-${b}`} x1={PEOPLE[a].x} y1={PEOPLE[a].y} x2={PEOPLE[b].x} y2={PEOPLE[b].y} strokeDasharray="2 8" />
        ))}
      </g>
      <line x1={PEOPLE[3].x} y1={PEOPLE[3].y} x2={PEOPLE[4].x} y2={PEOPLE[4].y} strokeWidth="5" strokeLinecap="round" className="stroke-mark-dot-2" />
      {PEOPLE.map((p) => (
        <g key={p.seed}>
          <circle cx={p.x} cy={p.y} r={p.r + 3} className="fill-mark-foreground" />
          <svg x={p.x - p.r} y={p.y - p.r} width={p.r * 2} height={p.r * 2} viewBox="0 0 64 64">
            <IllustratedAvatar seed={p.seed} />
          </svg>
        </g>
      ))}
      <g transform="translate(86 210)">
        <rect width="200" height="70" rx="14" className="fill-mark-foreground" />
        <rect x="14" y="14" width="42" height="42" rx="10" className="fill-accent-green-tint" />
        <path d="M27 35l6 6 11-12" fill="none" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="stroke-accent-green-ink" />
        <rect x="70" y="20" width="100" height="10" rx="5" className="fill-avatar-line" />
        <rect x="70" y="38" width="64" height="8" rx="4" className="fill-avatar-line/35" />
        <circle cx="178" cy="48" r="6" className="fill-accent-violet" />
      </g>
    </svg>
  );
}
