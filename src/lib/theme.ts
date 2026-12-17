/**
 * Light / dark theme preference. The choice lives in localStorage so it survives reloads; "system"
 * follows the operating system. The class `dark` on <html> switches every color token in globals.css.
 * Pure helpers only (no DOM access) so they can be unit-tested; the DOM work is in
 * src/components/theme/.
 */
export const THEME_STORAGE_KEY = "nw-theme";

export const THEME_PREFERENCES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

export const THEME_LABELS: Record<ThemePreference, string> = { light: "Light", dark: "Dark", system: "System" };

/** Anything unknown (empty, tampered, an older value) falls back to following the system. */
export function parseThemePreference(value: unknown): ThemePreference {
  return THEME_PREFERENCES.includes(value as ThemePreference) ? (value as ThemePreference) : "system";
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
}

/**
 * Runs in <head> before the first paint, so a dark-mode user never sees a white flash. It repeats
 * the two functions above in plain ES5 (it cannot import) and never throws: with storage blocked it
 * falls back to the system setting.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});var d=p==="dark"||(p!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})();`;
