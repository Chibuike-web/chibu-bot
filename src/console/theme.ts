"use client";

import { useState, useSyncExternalStore } from "react";

export type Theme = "light" | "dark" | "system";

/** Also read by the inline script in `src/app/layout.tsx`, which applies the theme and follows the system's. */
const KEY = "bot.theme";

const subscribe = () => () => {};

function getSnapshot(): Theme {
	try {
		const saved = window.localStorage.getItem(KEY);
		return saved === "light" || saved === "dark" ? saved : "system";
	} catch {
		return "system";
	}
}

function getServerSnapshot(): Theme {
	return "system";
}

/** Light, dark, or the system's. A pick of light or dark is remembered in this browser; system forgets it. */
export function useTheme(): readonly [Theme, (theme: Theme) => void] {
	const saved = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
	const [picked, setPicked] = useState<Theme | null>(null);

	const choose = (next: Theme) => {
		try {
			if (next === "system") window.localStorage.removeItem(KEY);
			else window.localStorage.setItem(KEY, next);
		} catch {
			// Storage is blocked: the pick lasts for this page only.
		}
		const shouldBeDark =
			next === "dark" ||
			(next === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
		const still = document.createElement("style");
		still.textContent = "*, *::before, *::after { transition: none !important; }";
		document.head.append(still);
		document.documentElement.setAttribute("data-theme", shouldBeDark ? "dark" : "light");
		requestAnimationFrame(() => requestAnimationFrame(() => still.remove()));
		setPicked(next);
	};

	return [picked ?? saved, choose] as const;
}
