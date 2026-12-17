/** Visual "required" star for a label. Screen readers get "required" from the input itself. */
export function RequiredMark() {
  return (
    <span aria-hidden="true" className="text-destructive">
      *
    </span>
  );
}
