import type { ComponentProps } from "react";

import { IllustratedAvatar } from "@/components/brand/illustrated-avatar";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

/**
 * A person's picture (UI.md "Brand"): their photo when they uploaded one, otherwise an illustrated
 * avatar picked from `seed` (their id). The fallback keeps whatever accessible name the caller
 * gives it (for example "No photo yet for …"); without one it is decorative.
 */
export function PersonAvatar({
  seed,
  src,
  alt = "",
  className,
  fallbackProps,
}: {
  seed: string;
  src?: string | null;
  alt?: string;
  className?: string;
  fallbackProps?: Omit<ComponentProps<typeof AvatarFallback>, "children" | "className">;
}) {
  return (
    <Avatar className={cn("bg-neutral-tint", className)}>
      {src ? <AvatarImage src={src} alt={alt} referrerPolicy="no-referrer" className="object-cover" /> : null}
      <AvatarFallback className="bg-transparent p-0" aria-hidden={fallbackProps?.["aria-label"] ? undefined : true} {...fallbackProps}>
        <IllustratedAvatar seed={seed} />
      </AvatarFallback>
    </Avatar>
  );
}
