import { describe, expect, it } from "vitest";

import { DEFAULT_ROLE, hasRole, isRole, normalizeRole, roleLabel } from "./roles";

describe("isRole / normalizeRole", () => {
  it("accepts only known platform roles", () => {
    expect(isRole("admin")).toBe(true);
    expect(isRole("user")).toBe(true);
    expect(isRole("owner")).toBe(false); // org roles are not platform roles
    expect(isRole(null)).toBe(false);
  });

  it("falls back to the default role when no user_roles row exists", () => {
    expect(normalizeRole(undefined)).toBe(DEFAULT_ROLE);
    expect(normalizeRole("bogus")).toBe(DEFAULT_ROLE);
    expect(normalizeRole("admin")).toBe("admin");
  });
});

describe("hasRole", () => {
  it("lets platform admins through every check", () => {
    expect(hasRole("admin", "admin")).toBe(true);
    expect(hasRole("admin", "user")).toBe(true);
  });

  it("blocks users from admin-only checks", () => {
    expect(hasRole("user", "admin")).toBe(false);
    expect(hasRole("user", ["user"])).toBe(true);
  });

  it("denies a missing role", () => {
    expect(hasRole(null, "user")).toBe(false);
  });
});

describe("roleLabel", () => {
  it("labels attendees, organizers and platform admins", () => {
    expect(roleLabel("user")).toBe("Attendee");
    expect(roleLabel("user", true)).toBe("Organizer");
    expect(roleLabel("admin", true)).toBe("Platform admin");
  });
});
