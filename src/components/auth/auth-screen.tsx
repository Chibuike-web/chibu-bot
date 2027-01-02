import { ChevronLeftIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";

export function AuthScreen({
	step,
	title,
	text,
	backHref,
	children,
}: {
	step?: string;
	title: string;
	text?: ReactNode;
	backHref?: string;
	children?: ReactNode;
}) {
	return (
		<div className="flex w-full max-w-[400px] flex-col">
			{backHref && (
				<Link
					href={backHref}
					className={buttonVariants({
						variant: "ghost",
						className: "fixed top-[max(1rem,env(safe-area-inset-top))] left-2 sm:left-4",
					})}
				>
					<ChevronLeftIcon />
					Back
				</Link>
			)}
			<header className="flex flex-col items-center text-center text-balance">
				<Image src="/bot/icon-192.png" alt="" width={48} height={48} className="mb-4 rounded-xl" />
				{step && <p className="mt-0 mb-1 text-xs text-muted-foreground">{step}</p>}
				<h1 className="m-0 text-base font-medium">{title}</h1>
				{text && <p className="mt-1 mb-0 text-sm text-muted-foreground">{text}</p>}
			</header>
			{children}
		</div>
	);
}
