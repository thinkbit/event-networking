"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

import { useResolvedTheme } from "@/components/theme/use-theme";

// shadcn/ui sonner wrapper. Uses the app's CSS variables so toasts match the theme, and follows the
// light/dark choice (src/components/theme).
function Toaster(props: ToasterProps) {
  const theme = useResolvedTheme();
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as React.CSSProperties
      }
      {...props}
    />
  );
}

export { Toaster };
