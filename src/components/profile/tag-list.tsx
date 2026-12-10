import { Badge } from "@/components/ui/badge";

/** A titled list of tag names; renders nothing when there are none. */
export function TagList({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <h2 className="text-sm font-medium">{title}</h2>
      <ul className="flex flex-wrap gap-1.5">
        {names.map((name) => (
          <li key={name}>
            <Badge variant="secondary">{name}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}
