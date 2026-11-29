// The theme painted: the one chosen, or with Same as Windows, Paper by day and the chosen dark theme at night. The native
// title bar is told whether it is light or dark, or with Same as Windows to follow Windows itself, so that the WebView's
// `prefers-color-scheme` keeps following Windows too.

import { useEffect, useState } from "react";
import type { Backend } from "../api/backend";
import type { Accent, DarkTheme, ThemeChoice } from "../api/types";

export type PaintedTheme = DarkTheme | "light";

export const THEME_CHOICES: readonly ThemeChoice[] = ["system", "graphite", "onyx", "charcoal", "midnight", "light"];
export const DARK_THEMES: readonly DarkTheme[] = ["graphite", "onyx", "charcoal", "midnight"];
export const ACCENTS: readonly Accent[] = ["blue", "violet", "teal", "lime", "amber", "rose"];

export function isDarkTheme(value: string): value is DarkTheme {
  return (DARK_THEMES as readonly string[]).includes(value);
}

export function asAccent(value: string): Accent {
  return (ACCENTS as readonly string[]).includes(value) ? (value as Accent) : "blue";
}

export function asThemeChoice(value: string): ThemeChoice {
  return (THEME_CHOICES as readonly string[]).includes(value) ? (value as ThemeChoice) : "graphite";
}

export function paintedTheme(choice: string, nightTheme: string, prefersDark: boolean): PaintedTheme {
  const night: DarkTheme = isDarkTheme(nightTheme) ? nightTheme : "graphite";
  if (choice === "system") {
    return prefersDark ? night : "light";
  }
  if (choice === "light" || isDarkTheme(choice)) {
    return choice;
  }
  return "graphite";
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

function prefersDarkNow(): boolean {
  return typeof window.matchMedia === "function" ? window.matchMedia(DARK_QUERY).matches : true;
}

/** Whether Windows is dark now, following its changes. */
export function usePrefersDark(): boolean {
  const [dark, setDark] = useState(prefersDarkNow);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return undefined;
    }
    const query = window.matchMedia(DARK_QUERY);
    const changed = () => setDark(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);
  return dark;
}

/** The title bar's theme: the painted theme's light or dark, or null, Windows' own, while the theme follows Windows. */
export function windowTheme(choice: string, painted: PaintedTheme): "light" | "dark" | null {
  if (asThemeChoice(choice) === "system") {
    return null;
  }
  return painted === "light" ? "light" : "dark";
}

/** Paints the theme and the accent on the page and gives the title bar its light or dark. */
export function useApplyTheme(backend: Backend, choice: string, nightTheme: string, accent: string): PaintedTheme {
  const prefersDark = usePrefersDark();
  const painted = paintedTheme(choice, nightTheme, prefersDark);
  const accentValue = asAccent(accent);
  const brightness = windowTheme(choice, painted);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = painted;
    root.dataset.accent = accentValue;
  }, [painted, accentValue]);

  useEffect(() => {
    void backend.setWindowTheme(brightness).catch(() => undefined);
  }, [backend, brightness]);

  return painted;
}
