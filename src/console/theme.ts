"use client";

import { useCallback, useLayoutEffect, useState } from "react";

import { useMediaQuery } from "@/hooks/use-media-query";

export type Theme = "light" | "dark" | "system";

/** Also read by the inline script in `src/app/layout.tsx`, which applies the theme before the first paint. */
const KEY = "bot.theme";

function stored(): Theme {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

/**
 * Light, dark, or the system's. A pick of light or dark is remembered in this
 * browser; system forgets it. The layout's inline script sets it before the
 * first paint; this keeps it set, since React's development remount clears
 * attributes it does not manage on `<html>`.
 */
export function useTheme(): readonly [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(stored);
  const systemLight = useMediaQuery("(prefers-color-scheme: light)");

  useLayoutEffect(() => {
    const shown = theme === "system" ? (systemLight ? "light" : "dark") : theme;
    const root = document.documentElement;
    if (root.getAttribute("data-theme") === shown) return;
    const still = document.createElement("style");
    still.textContent = "*, *::before, *::after { transition: none !important; }";
    document.head.append(still);
    root.setAttribute("data-theme", shown);
    requestAnimationFrame(() => requestAnimationFrame(() => still.remove()));
  }, [theme, systemLight]);

  const choose = useCallback((next: Theme) => {
    try {
      if (next === "system") window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, next);
    } catch {
      // Private browsing: the pick lasts for this page only.
    }
    setTheme(next);
  }, []);

  return [theme, choose] as const;
}
