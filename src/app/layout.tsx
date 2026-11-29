import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "./globals.css";
import { TooltipProvider } from "@/components/ui/tooltip";

export const metadata: Metadata = {
	title: { default: "chibu-bot", template: "%s · chibu-bot" },
	description: "A team of always-on AI teammates with a computer of their own.",
	applicationName: "chibu-bot",
};

export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	viewportFit: "cover",
	colorScheme: "dark light",
};

/**
 * Applies the operator's theme before the first paint: their pick from the
 * console (`src/console/theme.ts`), or else the system's.
 */
const THEME_SCRIPT = `
(function () {
	var saved = null;
	try {
		saved = localStorage.getItem("bot.theme");
	} catch (error) {
		// Reading localStorage throws when the browser blocks storage.
	}
	var systemIsLight = matchMedia("(prefers-color-scheme: light)").matches;
	var shouldBeDark = saved === "dark" || (saved !== "light" && !systemIsLight);
	document.documentElement.setAttribute("data-theme", shouldBeDark ? "dark" : "light");
})();
`;

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		// The inline script sets data-theme before React hydrates, so the DOM wins.
		<html lang="en" suppressHydrationWarning>
			<head>
				<script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
			</head>
			<body>
				<TooltipProvider>{children}</TooltipProvider>
			</body>
		</html>
	);
}
