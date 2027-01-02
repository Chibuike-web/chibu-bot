import { MailIcon, MonitorIcon } from "lucide-react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AuthScreen } from "@/components/auth/auth-screen";
import { FormError } from "@/components/auth/form-error";
import { VercelIcon, Way } from "@/components/auth/way";

import { localConsole } from "../../../agent/lib/access";
import { SESSION_COOKIE } from "../../../agent/lib/accounts/accounts";
import { accountsEnabled } from "../../../agent/lib/accounts/config";
import { findSession, vercelSignInReady } from "../../../agent/lib/accounts/directory";

export const metadata: Metadata = {
	title: "Welcome",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const ERRORS = new Map([
	["vercel", "We couldn't sign you in with Vercel. Try again."],
	["vercel-email", "Verify your email address on Vercel, then try again."],
]);

export default function WelcomePage({ searchParams }: { searchParams: SearchParams }) {
	return (
		<main className="grid min-h-dvh place-items-center px-4 py-6">
			<Suspense fallback={null}>
				<Welcome searchParams={searchParams} />
			</Suspense>
		</main>
	);
}

async function Welcome({ searchParams }: { searchParams: SearchParams }) {
	await io();
	if (!accountsEnabled()) redirect("/sign-in");

	const token = (await cookies()).get(SESSION_COOKIE)?.value;
	const session = token === undefined ? null : await findSession(token);
	if (session !== null) redirect("/bot");

	const host = (await headers()).get("host") ?? "";
	const local = localConsole(host);
	const vercelReady = await vercelSignInReady();
	const { error } = await searchParams;

	return (
		<AuthScreen title="Sign in to Chibu">
			<ul className="mt-6 mb-0 list-none overflow-hidden rounded-2xl bg-card p-0 outline outline-1 -outline-offset-1 outline-border">
				<Way href="/sign-up" icon={<MailIcon />} title="Continue with email and password" />
				{vercelReady ? (
					<Way
						href="/bot/v1/auth/vercel"
						icon={<VercelIcon />}
						title="Sign in with Vercel"
						leavesApp
					/>
				) : (
					<Way icon={<VercelIcon />} title="Sign in with Vercel" detail="Not available yet" />
				)}
				{local && <Way href="/bot" icon={<MonitorIcon />} title="Continue without signing in" />}
			</ul>
			<FormError gap={0} className="pt-2">
				{ERRORS.get(String(error)) ?? ""}
			</FormError>
		</AuthScreen>
	);
}
