import { ArrowLeftIcon, ChevronRightIcon, KeyRoundIcon, MailIcon, MonitorIcon } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { openAllowed } from "../../../../agent/lib/access";
import { SetupCheck } from "./setup-check";
import { LOGIN } from "./styles";

export const metadata: Metadata = {
	title: "Bot — sign in",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function LoginPage({ searchParams }: { searchParams: SearchParams }) {
	return (
		<main className={LOGIN}>
			<Suspense fallback={null}>
				<SignIn searchParams={searchParams} />
			</Suspense>
		</main>
	);
}

async function SignIn({ searchParams }: { searchParams: SearchParams }) {
	const { error, with: method } = await searchParams;
	if (error === "unconfigured") return <SetupCheck />;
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
					href="/bot/login?with=token"
					icon={<KeyRoundIcon />}
					title="Sign in with a token"
					detail="Opens one workspace"
				/>
				<Way icon={<VercelIcon />} title="Continue with Vercel" detail="Your Vercel account" />
				<Way icon={<MailIcon />} title="Email and password" detail="Your own account" />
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
				href="/bot/login"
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
	href?: string;
	icon: ReactNode;
	title: string;
	detail: string;
}) {
	const body = (
		<>
			<span className="flex size-9 flex-none items-center justify-center rounded-xl bg-secondary text-muted-foreground [&_svg]:size-4">
				{icon}
			</span>
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="text-sm text-foreground">{title}</span>
				<span className="text-xs text-muted-foreground">{detail}</span>
			</span>
			{href === undefined ? (
				<span className="flex-none rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">
					Soon
				</span>
			) : (
				<ChevronRightIcon className="size-4 flex-none text-muted-foreground" />
			)}
		</>
	);
	const row = "flex items-center gap-3 px-4 py-3 no-underline";
	return (
		<li className="border-t border-border first:border-t-0">
			{href === undefined ? (
				<div className={cn(row, "opacity-60")} aria-disabled="true">
					{body}
				</div>
			) : (
				<Link href={href} className={cn(row, "hover:bg-accent")}>
					{body}
				</Link>
			)}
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
