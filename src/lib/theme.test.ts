import { describe, expect, it } from "vitest";

import { THEME_INIT_SCRIPT, THEME_STORAGE_KEY, parseThemePreference, resolveTheme } from "./theme";

describe("parseThemePreference", () => {
  it("keeps the three known values", () => {
    expect(parseThemePreference("light")).toBe("light");
    expect(parseThemePreference("dark")).toBe("dark");
    expect(parseThemePreference("system")).toBe("system");
  });

  it("falls back to system for anything else", () => {
    for (const value of [null, undefined, "", "DARK", "blue", 3, {}]) expect(parseThemePreference(value)).toBe("system");
  });
});

describe("resolveTheme", () => {
  it("follows the system only for the system preference", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });
});

describe("THEME_INIT_SCRIPT", () => {
  function run(stored: string | null, systemDark: boolean): boolean {
    const classes = new Set<string>();
    const documentElement = {
      classList: {
        toggle: (name: string, force: boolean) => (force ? classes.add(name) : classes.delete(name)),
      },
    };
    const localStorage = { getItem: (key: string) => (key === THEME_STORAGE_KEY ? stored : null) };
    const window = { matchMedia: () => ({ matches: systemDark }) };
    new Function("localStorage", "window", "document", THEME_INIT_SCRIPT)(localStorage, window, { documentElement });
    return classes.has("dark");
  }

  it("agrees with resolveTheme for every stored value", () => {
    for (const stored of ["light", "dark", "system", null, "junk"]) {
      for (const systemDark of [true, false]) {
        expect(run(stored, systemDark), `${stored} / system dark ${systemDark}`).toBe(
          resolveTheme(parseThemePreference(stored), systemDark) === "dark",
        );
      }
    }
  });

  it("does not throw when storage is blocked", () => {
    const window = { matchMedia: () => ({ matches: true }) };
    const localStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => new Function("localStorage", "window", "document", THEME_INIT_SCRIPT)(localStorage, window, {})).not.toThrow();
  });
});
