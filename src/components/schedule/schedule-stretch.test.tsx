import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import type { ScheduleLocation, ScheduleWindow } from "@/lib/schedule/data";

vi.mock("@/app/(app)/organize/schedule/actions", () => ({
  saveWindow: vi.fn(),
  deleteWindow: vi.fn(),
  createLocation: vi.fn(),
  renameLocation: vi.fn(),
  setLocationActive: vi.fn(),
  setLocationReservation: vi.fn(),
  deleteLocation: vi.fn(),
}));

import { LocationManager } from "./location-manager";
import { WindowManager } from "./window-manager";
import { parseBreaks } from "@/lib/schedule/data";

/** NET-05-5: breaks in the window list and reserved locations in the locations list (fake data only). */
const EVENT = "e0000000-0000-4000-8000-000000000001";
const GROUPS = [
  { id: "f0000000-0000-4000-8000-000000000001", name: "Buyer" },
  { id: "f0000000-0000-4000-8000-000000000003", name: "Sponsor" },
];

const location = (n: number, patch: Partial<ScheduleLocation> = {}): ScheduleLocation => ({
  id: `91000000-0000-4000-8000-00000000000${n}`,
  name: `Table ${n}`,
  active: true,
  sortOrder: n,
  reservedGroupId: null,
  reservedGroupName: null,
  scheduledMeetings: 0,
  ...patch,
});

const window: ScheduleWindow = {
  id: "93000000-0000-4000-8000-000000000001",
  day: "2099-12-10",
  startAt: "2099-12-10T01:00:00.000Z",
  endAt: "2099-12-10T04:00:00.000Z",
  slotMinutes: 15,
  hasBreaks: true,
  breaks: [
    { start: "10:30", end: "10:45" },
    { start: "11:30", end: "11:45" },
  ],
  slots: [],
  locked: false,
};

describe("WindowManager breaks", () => {
  it("lists a window's breaks in words", () => {
    const html = renderToStaticMarkup(
      <WindowManager eventId={EVENT} timeZone="Asia/Manila" startsOn="2099-12-10" endsOn="2099-12-10" windows={[window]} />,
    );
    expect(html).toContain("Breaks 10:30–10:45, 11:30–11:45 (no meetings)");
  });
});

describe("parseBreaks", () => {
  it("turns stored instants into sorted local times and skips malformed entries", () => {
    expect(
      parseBreaks(
        [
          { start_at: "2026-12-10T07:00:00+00:00", end_at: "2026-12-10T07:15:00+00:00" },
          { start_at: "2026-12-10T10:30:00+08:00", end_at: "2026-12-10T10:45:00+08:00" },
          { start_at: "not a date", end_at: "2026-12-10T10:45:00+08:00" },
          { start_at: 1 },
          null,
        ],
        "Asia/Manila",
      ),
    ).toEqual([
      { start: "10:30", end: "10:45" },
      { start: "15:00", end: "15:15" },
    ]);
    expect(parseBreaks("[]", "Asia/Manila")).toEqual([]);
  });
});

describe("LocationManager reservations", () => {
  const html = renderToStaticMarkup(
    <LocationManager
      eventId={EVENT}
      groups={GROUPS}
      locations={[location(1), location(5, { name: "Sponsor Booth A", reservedGroupId: GROUPS[1].id, reservedGroupName: "Sponsor" })]}
    />,
  );

  it("shows which group a location is reserved for, with an icon", () => {
    expect(html).toMatch(/lucide-star[^>]*>.*?<\/svg>Reserved for Sponsor/);
    expect(html.match(/Reserved for Sponsor/g)).toHaveLength(1);
  });

  it("names every Reserve button by its visible text and the location", () => {
    expect(html).toContain('aria-label="Reserve Table 1 for a group"');
    expect(html).toContain('aria-label="Reserve Sponsor Booth A for a group"');
  });

  it("offers a labelled 'Reserved for' choice when adding a location", () => {
    const id = /<label[^>]*for="([^"]+)"[^>]*>Reserved for<\/label>/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toMatch(new RegExp(`<select[^>]*id="${id}"`));
    expect(html).toContain("Any meeting (not reserved)");
    expect(html).toContain(">Sponsor</option>");
  });

  it("hides reservations when the event has no attendee groups", () => {
    const plain = renderToStaticMarkup(<LocationManager eventId={EVENT} locations={[location(1)]} />);
    expect(plain).not.toContain("Reserve Table 1");
    expect(plain).not.toContain("Reserved for</label>");
  });
});
