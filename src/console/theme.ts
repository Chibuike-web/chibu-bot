"use client";

import { useState, useSyncExternalStore } from "react";

export type ThemePreference = "light" | "dark" | "system";

/** Also read by the inline script in `src/app/theme-script.ts`, which applies the theme and follows the system's. */
const KEY = "bot.theme";

const subscribe = () => () => {};

function getSnapshot(): ThemePreference {
	try {
		return (window.localStorage.getItem(KEY) as ThemePreference | null) ?? "system";
	} catch {
		return "system";
	}
}

function getServerSnapshot(): ThemePreference {
	return "system";
}

/** Light, dark, or the system's, remembered in this browser. */
export function useThemePreference() {
	const savedThemePreference = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
	const [themePreference, setThemePreference] = useState<ThemePreference | null>(null);

	const changeThemePreference = (next: ThemePreference) => {
		try {
			window.localStorage.setItem(KEY, next);
		} catch {
			// Storage is blocked: the pick lasts for this page only.
		}
		const shouldBeDark =
			next === "dark" ||
			(next === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
		const noTransitions = document.createElement("style");
		noTransitions.textContent = "*, *::before, *::after { transition: none !important; }";
		document.head.append(noTransitions);
		document.documentElement.setAttribute("data-theme", shouldBeDark ? "dark" : "light");
		requestAnimationFrame(() => requestAnimationFrame(() => noTransitions.remove()));
		setThemePreference(next);
	};

	return [themePreference ?? savedThemePreference, changeThemePreference] as const;
}
