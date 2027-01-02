import type { Metadata, Viewport } from "next";
import { io } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { type ReactNode, Suspense } from "react";

import { authenticate } from "../../../agent/lib/access";
import { accountsEnabled } from "../../../agent/lib/accounts/config";
import { nextStep } from "../../../agent/lib/accounts/directory";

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
				<Workspace>
					<Sidebar />
					{children}
				</Workspace>
			</Suspense>
		</>
	);
}

async function Workspace({ children }: { children: ReactNode }) {
	await io();
	if (!accountsEnabled()) return <Console>{children}</Console>;

	const incoming = await headers();
	const host = incoming.get("host") ?? "invalid";
	const gate = await authenticate(new Request("http://" + host + "/bot", { headers: incoming }));
	if (!gate.ok) redirect("/welcome");

	if (gate.access.profile.source === "account") {
		const unfinished = await nextStep(gate.access.workspaceId);
		if (unfinished !== null) redirect(unfinished);
	}

	return (
		<div className="contents" data-console-workspace={gate.access.workspaceId}>
			<Console>{children}</Console>
		</div>
	);
}
