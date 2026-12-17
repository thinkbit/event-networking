import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/(app)/organize/schedule/actions", () => ({
  saveWindow: vi.fn(),
  deleteWindow: vi.fn(),
  createLocation: vi.fn(),
  renameLocation: vi.fn(),
  setLocationActive: vi.fn(),
  deleteLocation: vi.fn(),
}));

import type { ScheduleLocation, ScheduleWindow } from "@/lib/schedule/data";
import { LocationManager } from "./location-manager";
import { WindowManager } from "./window-manager";

/** NET-05-4: names, labels and state words of the schedule editor (fake data only). */
const EVENT = "e0000000-0000-4000-8000-000000000001";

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

const slot = (n: number, booked: boolean) => ({
  id: `92000000-0000-4000-8000-00000000000${n}`,
  startsAt: new Date(Date.UTC(2099, 11, 10, 1, 15 * (n - 1))).toISOString(),
  endsAt: new Date(Date.UTC(2099, 11, 10, 1, 15 * n)).toISOString(),
  booked,
});

const window: ScheduleWindow = {
  id: "93000000-0000-4000-8000-000000000001",
  day: "2099-12-10",
  startAt: "2099-12-10T01:00:00.000Z",
  endAt: "2099-12-10T01:45:00.000Z",
  slotMinutes: 15,
  hasBreaks: false,
  breaks: [],
  slots: [slot(1, false), slot(2, true), slot(3, false)],
  locked: true,
};

describe("LocationManager", () => {
  const html = renderToStaticMarkup(
    <LocationManager eventId={EVENT} locations={[location(1), location(2, { active: false }), location(3)]} />,
  );

  it("names the location on every Activate / Deactivate button, so the buttons can be told apart", () => {
    expect(html).toContain('aria-label="Deactivate Table 1"');
    expect(html).toContain('aria-label="Activate Table 2"');
    expect(html).toContain('aria-label="Deactivate Table 3"');
    expect(html).not.toContain('aria-label="Deactivate"');
  });

  it("shows each location's state as a word with an icon, active ones too", () => {
    expect(html.match(/lucide-circle-check[^>]*>.*?<\/svg>Active</g)).toHaveLength(2);
    expect(html.match(/lucide-circle-off[^>]*>.*?<\/svg>Inactive</g)).toHaveLength(1);
  });

  it("gives the new location field a visible label tied to the input", () => {
    const id = /<label[^>]*for="([^"]+)"[^>]*>New location name<\/label>/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`id="${id}"`);
    expect(html).not.toMatch(/<label[^>]*class="[^"]*sr-only/);
  });
});

describe("WindowManager", () => {
  const html = renderToStaticMarkup(
    <WindowManager eventId={EVENT} timeZone="Asia/Manila" startsOn="2099-12-10" endsOn="2099-12-11" windows={[window]} />,
  );

  it("marks booked slots with a lock icon and words, not a coloured dot", () => {
    const booked = /<li><span[^>]*>(.*?)<\/span><\/li>/g;
    const items = [...html.matchAll(booked)].map((m) => m[1]);
    expect(items).toHaveLength(3);
    expect(items.filter((i) => i.includes("lucide-lock") && i.includes("(booked)"))).toHaveLength(1);
    expect(html).not.toContain("rounded-full bg-brand");
    expect(html).toContain("Show slots (1 booked, marked with a lock)");
  });

  it("gives every Edit button an id, so the focus can come back to it when the form closes", () => {
    expect(html).toContain(`id="edit-window-${window.id}"`);
  });
});
