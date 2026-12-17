// NET-06-5: the two organizer screens. The role is checked first; the limits page offers the form to
// owners and admins only; the booking page explains an empty state instead of showing a form that cannot work.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireOrganizer = vi.fn();
const resolveOrganizerEvent = vi.fn();
const loadRequestLimits = vi.fn();
const loadBookingData = vi.fn();

vi.mock("@/lib/auth/session", () => ({ requireOrganizer: () => requireOrganizer() }));
vi.mock("@/lib/meetings/event", () => ({ resolveOrganizerEvent: (...a: unknown[]) => resolveOrganizerEvent(...a) }));
vi.mock("@/lib/meetings/limits", () => ({ loadRequestLimits: (...a: unknown[]) => loadRequestLimits(...a) }));
vi.mock("@/lib/meetings/booking", () => ({ loadBookingData: (...a: unknown[]) => loadBookingData(...a) }));
vi.mock("./limits/actions", () => ({ saveRequestLimits: vi.fn() }));
vi.mock("./book/actions", () => ({ bookMeeting: vi.fn() }));

import BookPage from "./book/page";
import LimitsPage from "./limits/page";

const EVENT = "e0000000-0000-4000-8000-000000000001";
const event = { id: EVENT, name: "Sample Business Expo 2026", timeZone: "Asia/Manila", status: "open" };
const ok = (role: string, overrides: Record<string, unknown> = {}) => ({
  kind: "ok",
  events: [event],
  event: { ...event, ...overrides },
  role,
});

const render = async (page: (props: never) => Promise<React.ReactNode>, search: Record<string, string> = {}) =>
  renderToStaticMarkup((await page({ searchParams: Promise.resolve(search) } as never)) as React.ReactElement);

const days = [
  { day: "2026-12-10", label: "Thu 10 Dec", slots: [{ id: "s1", startsAt: "2026-12-10T01:00:00Z", endsAt: "2026-12-10T01:15:00Z", label: "9:00–9:15 AM" }] },
];
const people = [
  { id: "c1", name: "Sample Attendee 01", company: null, groupName: null },
  { id: "c2", name: "Sample Attendee 02", company: null, groupName: null },
];

beforeEach(() => {
  vi.clearAllMocks();
  requireOrganizer.mockResolvedValue({ id: "b0000000-0000-4000-8000-000000000001" });
  resolveOrganizerEvent.mockResolvedValue(ok("owner"));
  loadRequestLimits.mockResolvedValue({ maxRequestsPerDay: 5, maxPendingRequests: null });
  loadBookingData.mockResolvedValue({ people, peopleTruncated: false, days });
});

describe("/organize/meetings/limits", () => {
  it("checks the organizer role before reading anything", async () => {
    requireOrganizer.mockRejectedValue(new Error("REDIRECT:/forbidden"));
    await expect(render(LimitsPage)).rejects.toThrow("REDIRECT:/forbidden");
    expect(resolveOrganizerEvent).not.toHaveBeenCalled();
    expect(loadRequestLimits).not.toHaveBeenCalled();
  });

  it("shows one h1, a breadcrumb back to the meetings and the editable form to an owner", async () => {
    const html = await render(LimitsPage);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain("Request limits");
    expect(html).toContain(`href="/organize/meetings?event=${EVENT}"`);
    expect(html).toContain("Save limits");
    expect(html).toContain("Up to 5 requests per day per attendee.");
  });

  it("shows admins the form too, but staff only the values", async () => {
    resolveOrganizerEvent.mockResolvedValue(ok("admin"));
    expect(await render(LimitsPage)).toContain("Save limits");
    resolveOrganizerEvent.mockResolvedValue(ok("staff"));
    const html = await render(LimitsPage);
    expect(html).not.toContain("Save limits");
    expect(html).toContain("Only owners and admins can change the request limits.");
  });

  it("passes the requested event to the resolver and ignores anything that is not one id", async () => {
    await render(LimitsPage, { event: EVENT });
    expect(resolveOrganizerEvent).toHaveBeenLastCalledWith(EVENT);
    await render(LimitsPage, {});
    expect(resolveOrganizerEvent).toHaveBeenLastCalledWith(null);
  });

  it("explains when there is no event, and when the limits cannot be loaded", async () => {
    resolveOrganizerEvent.mockResolvedValue({ kind: "none" });
    expect(await render(LimitsPage)).toContain("No events yet");
    resolveOrganizerEvent.mockResolvedValue(ok("owner"));
    loadRequestLimits.mockResolvedValue(null);
    const html = await render(LimitsPage);
    expect(html).toContain("Could not load the request limits");
    expect(html).not.toContain("Save limits");
  });
});

describe("/organize/meetings/book", () => {
  it("checks the organizer role before reading anything", async () => {
    requireOrganizer.mockRejectedValue(new Error("REDIRECT:/login"));
    await expect(render(BookPage)).rejects.toThrow("REDIRECT:/login");
    expect(loadBookingData).not.toHaveBeenCalled();
  });

  it("shows the booking form to every organizer role", async () => {
    for (const role of ["owner", "admin", "staff"]) {
      resolveOrganizerEvent.mockResolvedValue(ok(role));
      const html = await render(BookPage);
      expect(html.match(/<h1/g), role).toHaveLength(1);
      expect(html, role).toContain("Book meeting");
      expect(html, role).toContain("First attendee");
    }
    expect(loadBookingData).toHaveBeenCalledWith(EVENT, "Asia/Manila");
  });

  it("warns when the event is not open", async () => {
    resolveOrganizerEvent.mockResolvedValue(ok("owner", { status: "closed" }));
    expect(await render(BookPage)).toContain("This event is not open");
  });

  it("explains an empty state instead of a form that cannot work", async () => {
    loadBookingData.mockResolvedValue({ people, peopleTruncated: false, days: [] });
    let html = await render(BookPage);
    expect(html).toContain("No upcoming time slots");
    expect(html).not.toContain("Book meeting");
    loadBookingData.mockResolvedValue({ people: people.slice(0, 1), peopleTruncated: false, days });
    html = await render(BookPage);
    expect(html).toContain("Not enough attendees yet");
    resolveOrganizerEvent.mockResolvedValue({ kind: "none" });
    expect(await render(BookPage)).toContain("No events yet");
  });
});
