import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";

const PROTECTION_SETTINGS =
	"https://vercel.com/d?to=%2F%5Bteam%5D%2F%5Bproject%5D%2Fsettings%2Fdeployment-protection&title=Deployment+Protection";
const ENV_SETTINGS =
	"https://vercel.com/d?to=%2F%5Bteam%5D%2F%5Bproject%5D%2Fsettings%2Fenvironment-variables&title=Environment+Variables";

/** Why the console is locked: this server has no password and anyone could reach it. */
export function SetupCheck({ vercel }: { vercel: boolean }) {
	return (
		<div className="flex w-full max-w-[400px] flex-col items-center gap-6 text-center">
			<Image src="/bot/icon-192.png" alt="" width={48} height={48} className="rounded-xl" />
			<div className="flex flex-col gap-1">
				<h1 className="m-0 text-base font-medium">
					{vercel ? "Protect this deployment" : "Set a console password"}
				</h1>
				<p className="m-0 text-sm text-muted-foreground">
					Anyone with this address could open Bot, so it stays locked until only you can.
				</p>
			</div>
			<ol className="m-0 w-full list-none overflow-hidden rounded-2xl bg-card p-0 text-left outline outline-1 -outline-offset-1 outline-border [&_a]:text-foreground [&_a]:underline [&_code]:rounded [&_code]:bg-foreground/10 [&_code]:px-1 [&_code]:font-mono">
				{vercel ? (
					<>
						<Step number={1}>
							Turn on Vercel Authentication for All Deployments in{" "}
							<a href={PROTECTION_SETTINGS} target="_blank" rel="noopener noreferrer">
								Deployment Protection
							</a>
							.
						</Step>
						<Step number={2}>
							Or add <code>BOT_CONSOLE_TOKEN</code> in{" "}
							<a href={ENV_SETTINGS} target="_blank" rel="noopener noreferrer">
								Environment Variables
							</a>
							, redeploy, and sign in with it.
						</Step>
					</>
				) : (
					<>
						<Step number={1}>
							Run <code>npm run setup</code>. It makes a password and saves it in <code>.env</code>.
						</Step>
						<Step number={2}>Restart the server.</Step>
						<Step number={3}>Sign in with that password.</Step>
					</>
				)}
			</ol>
			<Link href="/bot" className={buttonVariants()}>
				Check again
			</Link>
		</div>
	);
}

function Step({ number, children }: { number: number; children: ReactNode }) {
	return (
		<li className="flex gap-3 border-t border-border px-4 py-3 text-sm first:border-t-0">
			<span className="flex size-5 flex-none items-center justify-center rounded-full bg-secondary text-xs text-muted-foreground">
				{number}
			</span>
			<span className="min-w-0 text-muted-foreground">{children}</span>
		</li>
	);
}
