import type { Metadata } from "next";

import { PlaceholderPage } from "@/components/placeholder-page";

export const metadata: Metadata = { title: "My profile" };

export default function Page() {
  return <PlaceholderPage path="/profile" />;
}
