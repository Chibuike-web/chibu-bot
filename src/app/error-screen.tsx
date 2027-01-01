"use client";

import Image from "next/image";
import Link from "next/link";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button, buttonVariants } from "@/components/ui/button";

/** What error.tsx and global-error.tsx show: the 404 page's look, with a way to try again. */
export function ErrorScreen({ error, retry }: { error: unknown; retry: () => void }) {
	// A server error carries a digest that matches its line in the server's logs.
	const digest =
		error instanceof Error && "digest" in error && typeof error.digest === "string"
			? error.digest
			: null;
	return (
		<main className="grid min-h-dvh place-items-center px-4 py-6">
			<div className="flex w-full max-w-[400px] flex-col items-center gap-6 text-center">
				<Image src="/bot/icon-192.png" alt="" width={48} height={48} className="rounded-xl" />
				<AnimatedCollapse>
					<div className="flex flex-col gap-1">
						<h1 className="m-0 text-base font-medium">Something went wrong</h1>
						<p className="m-0 text-sm text-muted-foreground">
							This page hit a problem. Try again, or go back to the console.
						</p>
					</div>
				</AnimatedCollapse>
				<div className="flex gap-2">
					<Button onClick={retry}>Try again</Button>
					<Link href="/bot" className={buttonVariants({ variant: "secondary" })}>
						Open the console
					</Link>
				</div>
				{digest === null ? null : <p className="m-0 font-mono text-sm text-faint">Ref: {digest}</p>}
			</div>
		</main>
	);
}
