import type { Metadata } from "next";

import { PlaceholderPage } from "@/components/placeholder-page";

export const metadata: Metadata = { title: "Meeting requests" };

export default function Page() {
  return <PlaceholderPage path="/requests" />;
}
