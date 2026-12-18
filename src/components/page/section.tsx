import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type SectionProps = {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** A button or link on the right of the heading ("Add window"). */
  actions?: React.ReactNode;
  /** `card` (default) draws a bordered card; `plain` is a heading with content straight on the page. */
  variant?: "card" | "plain";
  /** h2 for a section of a page, h3 inside another section. */
  headingLevel?: "h2" | "h3";
  /** Id for the heading (so links and tests can point to it). */
  id?: string;
  className?: string;
  contentClassName?: string;
  children?: React.ReactNode;
};

/**
 * One titled block of a page. Use it instead of hand-built `<Card><CardHeader><CardTitle><h2>…`, so
 * every section has the same heading size, spacing and description style.
 */
export function Section({
  title,
  description,
  actions,
  variant = "card",
  headingLevel: Heading = "h2",
  id,
  className,
  contentClassName,
  children,
}: SectionProps) {
  const sizeClass = Heading === "h2" ? "text-xl font-bold tracking-tight" : "text-base";

  if (variant === "plain") {
    return (
      <section aria-labelledby={id} className={cn("space-y-3", className)}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <Heading id={id} className={cn("font-semibold", sizeClass)}>
              {title}
            </Heading>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions}
        </div>
        {children}
      </section>
    );
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>
          <Heading id={id} className={sizeClass}>
            {title}
          </Heading>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {actions && <CardAction>{actions}</CardAction>}
      </CardHeader>
      {children !== undefined && <CardContent className={contentClassName}>{children}</CardContent>}
    </Card>
  );
}
