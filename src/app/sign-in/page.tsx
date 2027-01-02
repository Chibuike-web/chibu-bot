import { MonitorIcon } from "lucide-react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { cookies } from "next/headers";
import Image from "next/image";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { VercelIcon, Way } from "@/components/auth/way";

import { openAllowed } from "../../../agent/lib/access";
import { SESSION_COOKIE } from "../../../agent/lib/accounts/accounts";
import { accountsEnabled } from "../../../agent/lib/accounts/config";
import { findSession } from "../../../agent/lib/accounts/directory";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = {
	title: "Sign in",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function SignInPage({ searchParams }: { searchParams: SearchParams }) {
	return (
		<main className="grid min-h-dvh place-items-center px-4 py-6">
			<Suspense fallback={null}>
				<SignIn searchParams={searchParams} />
			</Suspense>
		</main>
	);
}

async function SignIn({ searchParams }: { searchParams: SearchParams }) {
	const { error } = await searchParams;
	if (accountsEnabled()) {
		await io();
		const token = (await cookies()).get(SESSION_COOKIE)?.value;
		const session = token === undefined ? null : await findSession(token);
		if (session !== null) redirect("/bot");
		return <SignInForm />;
	}

	const open = openAllowed();
	if (error === "unconfigured" && open) redirect("/bot");

	return (
		<div className="flex w-full max-w-[400px] flex-col gap-6">
			<Heading title="Sign in to Chibu" />
			<ul className="m-0 list-none overflow-hidden rounded-2xl bg-card p-0 outline outline-1 -outline-offset-1 outline-border">
				{open ? (
					<Way
						href="/bot"
						icon={<MonitorIcon />}
						title="Use on this computer"
						detail="No account needed"
					/>
				) : (
					<Way
						icon={<MonitorIcon />}
						title="Use on this computer"
						detail="Add BOT_CONSOLE_OPEN=1 to .env and restart"
					/>
				)}
				<Way icon={<VercelIcon />} title="Continue with Vercel" detail="Not available yet" />
			</ul>
		</div>
	);
}

function Heading({ title }: { title: string }) {
	return (
		<header className="flex flex-col items-center gap-4 text-center">
			<Image src="/bot/icon-192.png" alt="" width={48} height={48} className="rounded-xl" />
			<h1 className="m-0 text-base font-medium">{title}</h1>
		</header>
	);
}
