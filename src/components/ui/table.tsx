import { ScrollRegion } from "@/components/scroll-region";
import { cn } from "@/lib/utils";

type TableProps = React.ComponentProps<"table"> & {
  /** Names the table for screen readers (also the visually hidden caption). */
  label: string;
  /** Minimum width before the table scrolls sideways inside its card (default 640 px). */
  minWidth?: number;
  /** Rows that restack on a phone (the invite list) set this to false and manage their own overflow. */
  scroll?: boolean;
};

/**
 * The table every list of records uses: a bordered card that scrolls sideways on a phone (the page
 * never does), a hidden caption, and the same header and cell padding.
 */
function Table({ label, minWidth = 640, scroll = true, className, style, children, ...props }: TableProps) {
  const table = (
    <table
      className={cn("w-full text-sm", className)}
      style={scroll ? { minWidth, ...style } : style}
      {...props}
    >
      <caption className="sr-only">{label}</caption>
      {children}
    </table>
  );
  return scroll ? (
    <ScrollRegion label={label}>{table}</ScrollRegion>
  ) : (
    <div className="overflow-hidden rounded-xl border bg-card">{table}</div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead className={cn("border-b bg-muted/50 text-left text-xs text-muted-foreground", className)} {...props} />;
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return <tbody className={cn("divide-y", className)} {...props} />;
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return <tr className={className} {...props} />;
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return <th scope="col" className={cn("px-4 py-3 font-medium", className)} {...props} />;
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return <td className={cn("px-4 py-3", className)} {...props} />;
}

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell };
