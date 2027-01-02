import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export function Way({
	href,
	icon,
	title,
	detail,
	leavesApp = false,
}: {
	href?: string;
	icon: ReactNode;
	title: string;
	detail?: string;
	leavesApp?: boolean;
}) {
	// Next's Link would prefetch the address, and a sign-in that leaves the app must only start on a click.
	const Anchor = leavesApp ? "a" : Link;
	const body = (
		<>
			<span className="flex size-9 flex-none items-center justify-center rounded-xl bg-secondary text-muted-foreground [&_svg]:size-4">
				{icon}
			</span>
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="text-sm text-foreground">{title}</span>
				{detail && <span className="text-sm text-muted-foreground">{detail}</span>}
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
				<Anchor
					href={href}
					className="flex items-center gap-3 px-4 py-3 no-underline hover:bg-accent"
				>
					{body}
					<ChevronRightIcon className="size-4 flex-none text-muted-foreground" />
				</Anchor>
			)}
		</li>
	);
}

export function VercelIcon() {
	return (
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
			<path d="M12 3 22 20H2L12 3Z" />
		</svg>
	);
}
