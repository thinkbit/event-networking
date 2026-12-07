import type { Metadata } from "next";

import { PlaceholderPage } from "@/components/placeholder-page";

export const metadata: Metadata = { title: "Organizer dashboard" };

export default function Page() {
  return <PlaceholderPage path="/organize" />;
}
