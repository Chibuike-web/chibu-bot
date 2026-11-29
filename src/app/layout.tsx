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

const THEME_SCRIPT = `
(function () {
	var media = matchMedia("(prefers-color-scheme: dark)");
	function applyTheme() {
		var saved = null;
		try {
			saved = localStorage.getItem("bot.theme");
		} catch (error) {
			// Reading localStorage throws when the browser blocks storage.
		}
		var shouldBeDark = saved === "dark" || (saved !== "light" && media.matches);
		document.documentElement.setAttribute("data-theme", shouldBeDark ? "dark" : "light");
	}
	applyTheme();
	media.addEventListener("change", applyTheme);
})();
`;

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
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
