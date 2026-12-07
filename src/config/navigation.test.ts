import { existsSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ALL_NAV_ITEMS, findNavItem, getNavSections, isNavItemActive } from "./navigation";

describe("navigation config", () => {
  it("maps every item to a NET-01..NET-08 module and unique href", () => {
    for (const item of ALL_NAV_ITEMS) {
      expect(item.taskKey, item.href).toMatch(/^NET-0[1-8]$/);
      for (const key of item.related ?? []) expect(key).toMatch(/^NET-0[1-8]$/);
    }
    const hrefs = ALL_NAV_ITEMS.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("has a page file for every nav item", () => {
    for (const item of ALL_NAV_ITEMS) {
      const file = join(process.cwd(), "src/app/(app)", item.href, "page.tsx");
      expect(existsSync(file), file).toBe(true);
    }
  });

  it("shows sections per audience", () => {
    const titles = (a: Parameters<typeof getNavSections>[0]) => getNavSections(a).map((s) => s.title);
    expect(titles({ role: "user", isOrganizer: false })).toEqual(["Networking"]);
    expect(titles({ role: "user", isOrganizer: true })).toEqual(["Networking", "Organize"]);
    expect(titles({ role: "admin", isOrganizer: false })).toEqual(["Networking", "Platform"]);
  });

  it("finds items and marks the active one", () => {
    expect(findNavItem("/organize/events")?.taskKey).toBe("NET-01");
    const dashboard = findNavItem("/organize")!;
    expect(isNavItemActive(dashboard, "/organize")).toBe(true);
    expect(isNavItemActive(dashboard, "/organize/events")).toBe(false);
    expect(isNavItemActive(findNavItem("/organize/events")!, "/organize/events/123")).toBe(true);
    expect(isNavItemActive(findNavItem("/")!, "/profile")).toBe(false);
  });
});
