import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";

import { cn } from "@/lib/utils";

const VARIANTS = {
  info: { icon: Info, box: "border-border bg-muted/50", iconClass: "text-muted-foreground" },
  success: { icon: CircleCheck, box: "border-success/40 bg-success/10", iconClass: "text-success" },
  warning: { icon: TriangleAlert, box: "border-warning/50 bg-warning/10", iconClass: "text-warning" },
  error: { icon: CircleAlert, box: "border-destructive/40 bg-destructive/10", iconClass: "text-destructive" },
} as const;

export type NoticeVariant = keyof typeof VARIANTS;

type NoticeProps = {
  variant?: NoticeVariant;
  /** Bold first line. */
  title?: string;
  className?: string;
  children: React.ReactNode;
};

/**
 * A message inside the page: "You joined the event", "Report dismissed", a failed save. Errors are
 * announced at once (`role="alert"`), the rest politely (`role="status"`). The text always keeps the
 * normal foreground color; the icon and border carry the meaning, so it reads in light and dark.
 */
export function Notice({ variant = "info", title, className, children }: NoticeProps) {
  const { icon: Icon, box, iconClass } = VARIANTS[variant];
  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      data-variant={variant}
      className={cn("flex items-start gap-2 rounded-md border px-3 py-2 text-sm text-foreground", box, className)}
    >
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", iconClass)} />
      <div className="min-w-0 space-y-0.5">
        {title && <p className="font-medium">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}
