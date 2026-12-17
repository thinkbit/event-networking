"use client";

import { useCallback, useSyncExternalStore } from "react";

import {
  THEME_STORAGE_KEY,
  parseThemePreference,
  resolveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme";

const CHANGE_EVENT = "nw-theme-change";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function readPreference(): ThemePreference {
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

function systemPrefersDark(): boolean {
  return window.matchMedia(DARK_QUERY).matches;
}

function apply(preference: ThemePreference) {
  document.documentElement.classList.toggle("dark", resolveTheme(preference, systemPrefersDark()) === "dark");
}

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(DARK_QUERY);
  const onSystem = () => {
    // Only the "system" preference follows the operating system.
    if (readPreference() === "system") apply("system");
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange); // another tab changed it
  media.addEventListener("change", onSystem);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
    media.removeEventListener("change", onSystem);
  };
}

/** The stored preference (server render and first client render say "system", then it settles). */
export function useThemePreference(): [ThemePreference, (next: ThemePreference) => void] {
  const preference = useSyncExternalStore(subscribe, readPreference, () => "system" as ThemePreference);
  const set = useCallback((next: ThemePreference) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage blocked: the theme still changes for this visit.
    }
    apply(next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return [preference, set];
}

/** "light" or "dark": what is actually showing (for libraries that need a theme name, such as the toaster). */
export function useResolvedTheme(): ResolvedTheme {
  const getSnapshot = () => resolveTheme(readPreference(), systemPrefersDark());
  return useSyncExternalStore(subscribe, getSnapshot, () => "light" as ResolvedTheme);
}
