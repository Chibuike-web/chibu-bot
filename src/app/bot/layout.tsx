import type { Metadata, Viewport } from "next";
import { type ReactNode, Suspense } from "react";

import { Console } from "@/console/console";
import { Sidebar } from "@/console/sidebar";
import { RosterSkeleton, ThreadSkeleton } from "@/console/skeletons";

import { ServiceWorker } from "./service-worker";

/** The console as an app on a phone's Home Screen: its title, and a status bar over its own background. */
export const metadata: Metadata = {
	appleWebApp: { capable: true, title: "Chibu", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: "#fbfbfc" },
		{ media: "(prefers-color-scheme: dark)", color: "#181818" },
	],
};

export default function ConsoleLayout({ children }: { children: ReactNode }) {
	return (
		<>
			{/* With credentials, so a deployment behind Vercel Authentication still serves it to the browser. */}
			<link rel="manifest" href="/bot/manifest.webmanifest" crossOrigin="use-credentials" />
			<ServiceWorker />
			<Suspense
				fallback={
					<div className="grid h-dvh overflow-hidden bg-ground sm:grid-cols-[var(--saved-sidebar-width,300px)_minmax(0,1fr)_auto]">
						<RosterSkeleton className="hidden sm:flex" />
						<ThreadSkeleton />
					</div>
				}
			>
				<Console>
					<Sidebar />
					{children}
				</Console>
			</Suspense>
		</>
	);
}
