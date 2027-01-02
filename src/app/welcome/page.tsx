import { MailIcon, MonitorIcon } from "lucide-react";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuthScreen } from "@/components/auth/auth-screen";
import { VercelIcon, Way } from "@/components/auth/way";

import { openAllowed } from "../../../agent/lib/access";
import { readSession, SESSION_COOKIE } from "../../../agent/lib/accounts/accounts";
import { accountsEnabled } from "../../../agent/lib/accounts/config";

export const metadata: Metadata = {
	title: "Welcome",
};

export default function WelcomePage() {
	return (
		<main className="grid min-h-dvh place-items-center px-4 py-6">
			<Suspense fallback={null}>
				<Welcome />
			</Suspense>
		</main>
	);
}

async function Welcome() {
	if (!accountsEnabled()) redirect("/sign-in");

	await connection();
	const token = (await cookies()).get(SESSION_COOKIE)?.value;
	const session = token === undefined ? null : readSession(token);
	if (session !== null) redirect("/bot");

	const host = (await headers()).get("host") ?? "";
	const hostname = host.replace(/:\d+$/, "");
	const local = openAllowed() && ["localhost", "127.0.0.1", "[::1]"].includes(hostname);

	return (
		<AuthScreen title="Sign in to Chibu">
			<ul className="mt-6 mb-0 list-none overflow-hidden rounded-2xl bg-card p-0 outline outline-1 -outline-offset-1 outline-border">
				<Way href="/sign-up" icon={<MailIcon />} title="Continue with email and password" />
				<Way icon={<VercelIcon />} title="Sign in with Vercel" detail="Not available yet" />
				{local && <Way href="/bot" icon={<MonitorIcon />} title="Continue without signing in" />}
			</ul>
		</AuthScreen>
	);
}
