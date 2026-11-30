import { ArrowLeftIcon, ChevronRightIcon, KeyRoundIcon, MonitorIcon } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { openAllowed, tokensConfigured, vercelAuthentication } from "../../../agent/lib/access";
import { SetupCheck } from "./setup-check";

export const metadata: Metadata = {
	title: "Sign in",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function LoginPage({ searchParams }: { searchParams: SearchParams }) {
	return (
		<main className="grid min-h-dvh place-items-center px-4 py-6">
			<Suspense fallback={null}>
				<SignIn searchParams={searchParams} />
			</Suspense>
		</main>
	);
}

async function SignIn({ searchParams }: { searchParams: SearchParams }) {
	const { error, with: method } = await searchParams;
	if (error === "unconfigured") {
		if (tokensConfigured() || openAllowed()) redirect("/bot");
		return <SetupCheck vercel={process.env.VERCEL === "1"} />;
	}
	if (method === "token" || error === "invalid") return <TokenForm failed={error === "invalid"} />;

	return (
		<div className="flex w-full max-w-[400px] flex-col gap-6">
			<Heading title="Sign in to Bot" />
			<ul className="m-0 list-none overflow-hidden rounded-2xl bg-card p-0 outline outline-1 -outline-offset-1 outline-border">
				{openAllowed() ? (
					<Way
						href="/bot"
						icon={<MonitorIcon />}
						title="Use on this computer"
						detail="No account needed"
					/>
				) : null}
				<Way
					href="/login?with=token"
					icon={<KeyRoundIcon />}
					title="Sign in with a token"
					detail="Opens one workspace"
				/>
				{vercelAuthentication() ? (
					<Way
						href="/bot"
						icon={<VercelIcon />}
						title="Continue with Vercel"
						detail="Your Vercel account"
					/>
				) : null}
			</ul>
		</div>
	);
}

function TokenForm({ failed }: { failed: boolean }) {
	return (
		<div className="flex w-full max-w-[400px] flex-col gap-6">
			<Heading title="Sign in with a token" />
			<form
				className="flex flex-col gap-3 rounded-3xl bg-card p-4 outline outline-1 -outline-offset-1 outline-border"
				method="post"
				action="/bot/v1/session"
			>
				<Input
					type="password"
					name="token"
					autoComplete="current-password"
					placeholder="Console token"
					aria-label="Console token"
					aria-invalid={failed}
					required
					autoFocus
				/>
				{failed ? <p className="m-0 text-xs text-destructive">That token did not work.</p> : null}
				<Button type="submit">Continue</Button>
			</form>
			<Link
				href="/login"
				className="mx-auto flex items-center gap-1.5 text-sm text-muted-foreground no-underline hover:text-foreground"
			>
				<ArrowLeftIcon className="size-4" />
				Other ways to sign in
			</Link>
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

function Way({
	href,
	icon,
	title,
	detail,
}: {
	href: string;
	icon: ReactNode;
	title: string;
	detail: string;
}) {
	return (
		<li className="border-t border-border first:border-t-0">
			<Link href={href} className="flex items-center gap-3 px-4 py-3 no-underline hover:bg-accent">
				<span className="flex size-9 flex-none items-center justify-center rounded-xl bg-secondary text-muted-foreground [&_svg]:size-4">
					{icon}
				</span>
				<span className="flex min-w-0 flex-1 flex-col">
					<span className="text-sm text-foreground">{title}</span>
					<span className="text-xs text-muted-foreground">{detail}</span>
				</span>
				<ChevronRightIcon className="size-4 flex-none text-muted-foreground" />
			</Link>
		</li>
	);
}

function VercelIcon() {
	return (
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
			<path d="M12 3 22 20H2L12 3Z" />
		</svg>
	);
}
