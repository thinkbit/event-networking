import { describe, expect, it } from "vitest";

import { isAdminRoute, isOrganizerRoute, isPublicRoute, safeNextPath } from "./routes";

describe("isPublicRoute", () => {
  it("keeps only login, auth and the 403 page open", () => {
    for (const path of ["/login", "/auth/callback", "/forbidden"]) {
      expect(isPublicRoute(path), path).toBe(true);
    }
  });

  it("protects everything else, including look-alike prefixes", () => {
    for (const path of ["/", "/profile", "/directory", "/organize", "/admin", "/loginx", "/authz"]) {
      expect(isPublicRoute(path), path).toBe(false);
    }
  });
});

describe("isAdminRoute", () => {
  it("matches /admin and its sub-paths only", () => {
    expect(isAdminRoute("/admin")).toBe(true);
    expect(isAdminRoute("/admin/organizations")).toBe(true);
    expect(isAdminRoute("/administrator")).toBe(false);
    expect(isAdminRoute("/organize")).toBe(false);
  });
});

describe("isOrganizerRoute", () => {
  it("matches /organize and its sub-paths only", () => {
    expect(isOrganizerRoute("/organize")).toBe(true);
    expect(isOrganizerRoute("/organize/events")).toBe(true);
    expect(isOrganizerRoute("/organizer")).toBe(false);
    expect(isOrganizerRoute("/")).toBe(false);
  });
});

describe("safeNextPath", () => {
  it("keeps same-origin paths", () => {
    expect(safeNextPath("/directory?tag=ai")).toBe("/directory?tag=ai");
  });

  it("rejects open-redirect attempts", () => {
    expect(safeNextPath("https://evil.example")).toBe("/");
    expect(safeNextPath("//evil.example")).toBe("/");
    expect(safeNextPath("/\\evil.example")).toBe("/");
    expect(safeNextPath(null)).toBe("/");
  });
});
