import { ChevronRightIcon, MonitorIcon } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { openAllowed } from "../../../agent/lib/access";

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
	const { error } = await searchParams;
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
				<span className="text-sm text-muted-foreground">{detail}</span>
			</span>
		</>
	);
	return (
		<li className="border-t border-border first:border-t-0">
			{href === undefined ? (
				<div aria-disabled="true" className="flex items-center gap-3 px-4 py-3 opacity-50">
					{body}
				</div>
			) : (
				<Link
					href={href}
					className="flex items-center gap-3 px-4 py-3 no-underline hover:bg-accent"
				>
					{body}
					<ChevronRightIcon className="size-4 flex-none text-muted-foreground" />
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
