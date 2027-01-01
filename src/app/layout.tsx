import { Agentation } from "agentation";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "./globals.css";
import { TooltipProvider } from "@/components/ui/tooltip";

import { LAYOUT_SCRIPT } from "./layout-script";
import { THEME_SCRIPT } from "./theme-script";

export const metadata: Metadata = {
	title: { default: "Chibu", template: "%s · Chibu" },
	description: "A team of always-on AI teammates with a computer of their own.",
	applicationName: "Chibu",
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
				<script dangerouslySetInnerHTML={{ __html: LAYOUT_SCRIPT }} />
			</head>
			<body>
				<div className="isolate">
					<TooltipProvider>{children}</TooltipProvider>
				</div>
				{process.env.NODE_ENV === "development" && <Agentation />}
			</body>
		</html>
	);
}
