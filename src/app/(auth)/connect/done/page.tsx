import { CheckIcon, MonitorIcon, SparklesIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AuthScreen } from "@/components/auth/auth-screen";
import { buttonVariants } from "@/components/ui/button";

import { nextStep } from "../../../../../agent/lib/accounts/directory";
import { signedIn } from "../session";

export const metadata: Metadata = {
	title: "All set",
};

const SERVICES = [
	{ name: "Sandbox", Icon: MonitorIcon },
	{ name: "AI gateway", Icon: SparklesIcon },
];

export default function AllSetPage() {
	return (
		<Suspense fallback={null}>
			<AllSet />
		</Suspense>
	);
}

async function AllSet() {
	const { workspaceId } = await signedIn();
	const unfinished = await nextStep(workspaceId);
	if (unfinished !== null) redirect(unfinished);

	return (
		<AuthScreen
			title="You're all set"
			text="HQ is ready. Tell it what you need done and it will suggest the Bots to hire."
		>
			<ul className="mt-6 mb-0 list-none rounded-2xl bg-card p-0 outline outline-1 -outline-offset-1 outline-border">
				{SERVICES.map(({ name, Icon }) => (
					<li
						key={name}
						className="flex items-center gap-3 border-t border-border px-4 py-3 first:border-t-0"
					>
						<span className="flex size-9 flex-none items-center justify-center rounded-xl bg-secondary text-muted-foreground">
							<Icon className="size-4" />
						</span>
						<span className="flex min-w-0 flex-1 flex-col text-sm">
							<span>{name}</span>
							<span className="text-muted-foreground">Connected</span>
						</span>
						<CheckIcon className="size-4 flex-none text-success" />
					</li>
				))}
			</ul>
			<Link href="/bot" className={buttonVariants({ className: "mt-12 w-full" })}>
				Open Chibu
			</Link>
		</AuthScreen>
	);
}
