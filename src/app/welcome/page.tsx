import { MailIcon, MonitorIcon } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AuthScreen } from "@/components/auth/auth-screen";
import { FormError } from "@/components/auth/form-error";
import { VercelIcon, Way } from "@/components/auth/way";

import { localConsole } from "../../../agent/lib/access";
import { accountsEnabled } from "../../../agent/lib/accounts/config";
import { ClearError } from "./clear-error";

export const metadata: Metadata = {
	title: "Welcome",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const ERRORS = new Map([
	["vercel", "We couldn't sign you in with Vercel. Try again."],
	["vercel-setup", "Sign in with Vercel isn't available yet. Use email and password."],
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
	const { error } = await searchParams;
	if (!accountsEnabled()) redirect("/sign-in");

	const host = (await headers()).get("host") ?? "";
	const local = localConsole(host);

	return (
		<AuthScreen title="Sign in to Chibu">
			<ul className="mt-6 mb-0 list-none overflow-hidden rounded-2xl bg-card p-0 outline outline-1 -outline-offset-1 outline-border">
				<Way href="/sign-up" icon={<MailIcon />} title="Continue with email and password" />
				<Way
					href="/bot/v1/auth/vercel"
					icon={<VercelIcon />}
					title="Sign in with Vercel"
					leavesApp
				/>
				{local && <Way href="/bot" icon={<MonitorIcon />} title="Continue without signing in" />}
			</ul>
			<FormError gap={0} className="pt-2">
				{ERRORS.get(String(error)) ?? ""}
			</FormError>
			{error && <ClearError />}
		</AuthScreen>
	);
}
