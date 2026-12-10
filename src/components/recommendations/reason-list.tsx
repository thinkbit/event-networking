/** The plain-words reasons a person matches (or a note when there are none). */
export function ReasonList({ name, reasons }: { name: string; reasons: readonly string[] }) {
  if (reasons.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No shared interests or offers right now. Their profile or yours may have changed since you saved them.
      </p>
    );
  }
  return (
    <ul aria-label={`Why ${name} matches`} className="list-disc space-y-1 pl-4 text-sm">
      {reasons.map((reason) => (
        <li key={reason}>{reason}</li>
      ))}
    </ul>
  );
}
