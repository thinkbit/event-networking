import { APP_NAME } from "@/config/app";
import { cn } from "@/lib/utils";

/**
 * ThinkBIT Labs brand (UI.md "Brand"). The product mark is a blue tile with the Labs dots (white,
 * light green, light violet) and the product's glyph, two people joined by a link. Decorative:
 * always next to the product name, so it is hidden from screen readers.
 */
export function ProductMark({ className, onMark = false }: { className?: string; onMark?: boolean }) {
  // On the blue sign-in panel the tile turns white and the glyph blue, so it still reads as a tile.
  const glyph = onMark ? "stroke-mark" : "stroke-mark-foreground";
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false" className={cn("size-9 shrink-0", className)}>
      <rect width="40" height="40" rx="9" className={onMark ? "fill-mark-foreground" : "fill-mark"} />
      <circle cx="9" cy="13" r="2.2" className={onMark ? "fill-mark" : "fill-mark-foreground"} />
      <circle cx="9" cy="20" r="2.2" className={onMark ? "fill-accent-green" : "fill-mark-dot-2"} />
      <circle cx="9" cy="27" r="2.2" className={onMark ? "fill-accent-violet" : "fill-mark-dot-3"} />
      <circle cx="19" cy="14" r="4" fill="none" strokeWidth="2.4" className={glyph} />
      <circle cx="29" cy="26" r="4" fill="none" strokeWidth="2.4" className={glyph} />
      <path d="M22 17l4 6" strokeWidth="2.4" strokeLinecap="round" className={glyph} />
    </svg>
  );
}

/** The product name over "by ThinkBIT Labs", beside the mark. Used in every header. */
export function Wordmark({
  className,
  tone = "default",
}: {
  className?: string;
  /** "mark" for the blue sign-in panel. */
  tone?: "default" | "mark";
}) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <ProductMark onMark={tone === "mark"} />
      <span className="flex flex-col leading-none">
        <span className="text-base font-bold tracking-tight">{APP_NAME}</span>
        <span className={cn("pt-1 text-xs font-semibold", tone === "default" ? "text-muted-foreground" : "text-mark-foreground/85")}>
          by ThinkBIT Labs
        </span>
      </span>
    </span>
  );
}
