import { groupStyle } from "@/components/brand/group-style";
import { Badge } from "@/components/ui/badge";

/** An attendee group as a tinted badge with its icon (UI.md "Brand"). */
export function GroupBadge({ name }: { name: string }) {
  const { icon: Icon, tone } = groupStyle(name);
  return (
    <Badge variant={tone}>
      <Icon aria-hidden="true" />
      {name}
    </Badge>
  );
}
