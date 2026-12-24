import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "./globals.css";
import { TooltipProvider } from "@/components/ui/tooltip";

import { THEME_SCRIPT } from "./theme-script";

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

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
			</head>
			<body>
				<div className="isolate">
					<TooltipProvider>{children}</TooltipProvider>
				</div>
			</body>
		</html>
	);
}
