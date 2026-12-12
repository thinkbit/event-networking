import {
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Contact,
  Flag,
  Handshake,
  Inbox,
  LayoutDashboard,
  MessagesSquare,
  Sparkles,
  Store,
  Tags,
  UserRound,
  Users,
  UsersRound,
  Wand2,
  type LucideIcon,
} from "lucide-react";

import type { Role } from "@/lib/auth/roles";

/**
 * Sidebar navigation. `taskKey` is the backlog module that builds the page (NET-01..NET-08 in
 * backlog/modules.json; the GitHub issue has the same key). When you implement a page, replace its
 * <PlaceholderPage /> but keep the nav entry.
 */
export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  taskKey: string;
  description: string;
  related?: string[];
  /** Active only on this exact path (section roots such as "/" and "/organize"). */
  exact?: boolean;
};

export type NavSection = { title: string; items: NavItem[] };

export type NavAudience = { role: Role; isOrganizer: boolean };

/** Every signed-in user (attendee features work once they have joined an event). */
export const ATTENDEE_NAV: NavItem[] = [
  {
    title: "My events",
    href: "/",
    icon: CalendarDays,
    taskKey: "NET-02",
    description: "Join an event with its join code or invite, and pick the event you are networking at.",
    related: ["NET-01"],
    exact: true,
  },
  {
    title: "My profile",
    href: "/profile",
    icon: UserRound,
    taskKey: "NET-02",
    description:
      "Your profile for this event (name, job title, company, bio, photo, links) with a completeness meter, plus your interests and what you offer or look for.",
    related: ["NET-03"],
  },
  {
    title: "People",
    href: "/directory",
    icon: Users,
    taskKey: "NET-02",
    description: "Search attendees by name, company, group and tag. Visibility and blocks are applied by the database.",
  },
  {
    title: "Recommended",
    href: "/recommendations",
    icon: Sparkles,
    taskKey: "NET-04",
    description: "People ranked by match score with the reason shown. Save or skip; saved list.",
  },
  {
    title: "Meeting requests",
    href: "/requests",
    icon: Inbox,
    taskKey: "NET-06",
    description: "Request a 1:1 meeting in a free slot, accept or decline, inbox and sent list.",
  },
  {
    title: "My agenda",
    href: "/agenda",
    icon: CalendarClock,
    taskKey: "NET-06",
    description: "Your confirmed meetings with time and table, cancel or propose a new time.",
    related: ["NET-07"],
  },
  {
    title: "Availability",
    href: "/availability",
    icon: CalendarRange,
    taskKey: "NET-05",
    description: "Block out slots you cannot meet in; day view of your open and busy slots.",
  },
  {
    title: "Messages",
    href: "/messages",
    icon: MessagesSquare,
    taskKey: "NET-07",
    description: "Chat with people you have an accepted meeting with, with unread counts.",
  },
  {
    title: "Contacts & badge",
    href: "/contacts",
    icon: Contact,
    taskKey: "NET-07",
    description: "Your badge QR for others to scan, your saved contacts with private notes, vCard download.",
  },
  {
    title: "My leads",
    href: "/leads",
    icon: Store,
    taskKey: "NET-08",
    description: "Sponsors and exhibitors: the people you scanned or met, notes you can share with the organizers, and a CSV of your own leads.",
  },
];

/** Users with at least one org role (owner, admin, staff). */
export const ORGANIZER_NAV: NavItem[] = [
  {
    title: "Dashboard",
    href: "/organize",
    icon: LayoutDashboard,
    taskKey: "NET-08",
    description: "Per event: attendees joined, profiles completed, requests sent, acceptance rate, meetings booked and held, by day.",
    exact: true,
  },
  {
    title: "Events",
    href: "/organize/events",
    icon: CalendarDays,
    taskKey: "NET-01",
    description: "Create and edit events (dates, venue, time zone, status draft/open/closed) and organizer roles.",
  },
  {
    title: "Attendees & invites",
    href: "/organize/attendees",
    icon: UsersRound,
    taskKey: "NET-01",
    description: "CSV import with validation report, join code, invite list with search and status.",
  },
  {
    title: "Tags & groups",
    href: "/organize/interests",
    icon: Tags,
    taskKey: "NET-03",
    description: "Tag categories and tags, attendee groups and which groups may request meetings with which.",
  },
  {
    title: "Slots & locations",
    href: "/organize/schedule",
    icon: CalendarRange,
    taskKey: "NET-05",
    description: "Meeting windows per day that generate slots, and tables or rooms (one meeting per slot).",
  },
  {
    title: "Matchmaking",
    href: "/organize/matchmaking",
    icon: Wand2,
    taskKey: "NET-04",
    description: "Weights per match factor, pinned recommendations for a group, and a preview per attendee.",
  },
  {
    title: "Meetings",
    href: "/organize/meetings",
    icon: Handshake,
    taskKey: "NET-08",
    description: "All meetings with filters, no-show marking and CSV export.",
    related: ["NET-06"],
  },
  {
    title: "Sponsor leads",
    href: "/organize/leads",
    icon: Store,
    taskKey: "NET-08",
    description: "Per sponsor or exhibitor: the attendees they met or scanned, with the notes they chose to share, and a CSV.",
  },
  {
    title: "Reports",
    href: "/organize/reports",
    icon: Flag,
    taskKey: "NET-02",
    description: "Review queue for reported profiles.",
  },
];

/** Platform admins (networking.user_roles): read-only across all organizations. */
export const ADMIN_NAV: NavItem[] = [
  {
    title: "Organizations",
    href: "/admin",
    icon: Building2,
    taskKey: "NET-01",
    description: "Read-only list of all organizations and their events, for platform operators.",
    related: ["NET-08"],
    exact: true,
  },
];

export function getNavSections({ role, isOrganizer }: NavAudience): NavSection[] {
  const sections: NavSection[] = [{ title: "Networking", items: ATTENDEE_NAV }];
  if (isOrganizer) sections.push({ title: "Organize", items: ORGANIZER_NAV });
  if (role === "admin") sections.push({ title: "Platform", items: ADMIN_NAV });
  return sections;
}

export const ALL_NAV_ITEMS: NavItem[] = [...ATTENDEE_NAV, ...ORGANIZER_NAV, ...ADMIN_NAV];

export function findNavItem(href: string): NavItem | undefined {
  return ALL_NAV_ITEMS.find((item) => item.href === href);
}

/** True when `item` is the active nav item for `pathname`. */
export function isNavItemActive(item: Pick<NavItem, "href" | "exact">, pathname: string): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
