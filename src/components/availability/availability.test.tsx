import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/(app)/availability/actions", () => ({ setSlotAvailability: vi.fn() }));

import { buildAvailabilityDays } from "@/lib/domain/availability";
import { DaySummary, DayTabs, DayView } from "./day-view";

const slot = (id: string, startsAt: string) => ({
  id,
  startsAt,
  endsAt: new Date(new Date(startsAt).getTime() + 15 * 60_000).toISOString(),
});

const days = buildAvailabilityDays(
  [
    slot("10000000-0000-4000-8000-000000000001", "2099-12-10T01:00:00.000Z"),
    slot("10000000-0000-4000-8000-000000000002", "2099-12-10T01:15:00.000Z"),
    slot("10000000-0000-4000-8000-000000000003", "2099-12-10T01:30:00.000Z"),
    slot("10000000-0000-4000-8000-000000000004", "2099-12-11T01:00:00.000Z"),
  ],
  {
    blockedIds: ["10000000-0000-4000-8000-000000000002"],
    busyIds: ["10000000-0000-4000-8000-000000000002", "10000000-0000-4000-8000-000000000003"],
    now: new Date("2099-01-01T00:00:00Z"),
    timeZone: "Asia/Manila",
  },
);

describe("DayView", () => {
  const html = renderToStaticMarkup(<DayView day={days[0]} />);

  it("shows each slot as Open, Blocked or Meeting in words, not colour alone", () => {
    expect(html).toContain('data-state="open"');
    expect(html).toContain('data-state="blocked"');
    expect(html).toContain('data-state="busy"');
    expect(html).toContain(">Open<");
    expect(html).toContain(">Blocked<");
    expect(html).toContain(">Meeting<");
    expect(html).toContain("9:00–9:15 AM");
  });

  it("offers Block on open slots and Make available on blocked ones, with labels that name the time", () => {
    expect(html).toContain('aria-label="Block Thu 10 Dec, 9:00–9:15 AM: I cannot meet then"');
    expect(html).toContain('aria-label="Make available: Thu 10 Dec, 9:15–9:30 AM"');
  });

  it("keeps the toggle buttons focusable: never the disabled attribute, the visible text in the name (NET-05-4)", () => {
    const buttons = [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)];
    expect(buttons).toHaveLength(2);
    for (const [, attrs, inner] of buttons) {
      expect(attrs).not.toMatch(/\sdisabled(=|\s|$)/);
      const visible = inner.replace(/<[^>]+>/g, "").trim();
      const name = /aria-label="([^"]+)"/.exec(attrs)?.[1] ?? "";
      expect(["Block", "Make available"]).toContain(visible);
      expect(name.startsWith(visible)).toBe(true);
    }
  });

  it("offers no toggle on a slot with a meeting and says to cancel it in the agenda first", () => {
    expect(html).not.toContain("Block Thu 10 Dec, 9:30–9:45 AM");
    expect(html).toContain('href="/agenda"');
    expect(html).toContain("cancel the meeting in your agenda");
  });

  it("offers no toggle on a slot that is over", () => {
    const past = buildAvailabilityDays([slot("s", "2020-01-01T01:00:00.000Z")], { blockedIds: [], busyIds: [], now: new Date(), timeZone: "Asia/Manila" });
    const pastHtml = renderToStaticMarkup(<DayView day={past[0]} />);
    expect(pastHtml).toContain("Over");
    expect(pastHtml).not.toContain("<form");
  });
});

describe("DayTabs and DaySummary", () => {
  it("links every event day and marks the shown one", () => {
    const html = renderToStaticMarkup(<DayTabs days={days} current="2099-12-11" />);
    expect(html).toContain('href="/availability?day=2099-12-10"');
    expect(html).toMatch(/<a aria-current="date"[^>]*href="\/availability\?day=2099-12-11"/);
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });

  it("hides the day picker for a one-day event", () => {
    expect(renderToStaticMarkup(<DayTabs days={days.slice(0, 1)} current={days[0].day} />)).toBe("");
  });

  it("counts open, blocked and meeting slots", () => {
    expect(renderToStaticMarkup(<DaySummary day={days[0]} />)).toContain("1 open · 1 blocked · 1 meeting");
  });
});
