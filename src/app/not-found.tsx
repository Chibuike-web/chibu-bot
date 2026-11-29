import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Not found", robots: { index: false } };

export default function NotFound() {
	return (
		<main className="grid min-h-dvh place-items-center px-4 py-6">
			<div className="flex w-full max-w-[400px] flex-col items-center gap-6 text-center">
				<Image src="/bot/icon-192.png" alt="" width={48} height={48} className="rounded-xl" />
				<div className="flex flex-col gap-1">
					<h1 className="m-0 text-base font-medium">Page not found</h1>
					<p className="m-0 text-sm text-muted-foreground">There is nothing at this address.</p>
				</div>
				<Link href="/bot" className={buttonVariants()}>
					Open the console
				</Link>
			</div>
		</main>
	);
}
