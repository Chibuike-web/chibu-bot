"use client";

import { CheckCircle2Icon } from "lucide-react";
import { type FormEvent, useEffect, useEffectEvent, useRef, useState } from "react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { type CatalogEntry, KEY_REFUSED } from "../../agent/lib/catalog";
import type { PublicConnector } from "../../agent/lib/connectors";
import { api } from "./api";
import type { InputResolution } from "./asks";
import { BrandMark } from "./brands";
import { answerRequest, type RoomStore, sendMessage } from "./room-store";
import { signInAddress } from "./sign-in-address";

const CHECK_EVERY_MS = 2_000;
const SIGN_IN_EXPIRES_MS = 15 * 60_000;

async function findConnector(app: CatalogEntry): Promise<PublicConnector | undefined> {
	const response = await api("/bot/v1/connectors");
	if (!response.ok) throw new Error("Could not load connectors.");
	const { connectors } = (await response.json()) as { connectors: PublicConnector[] };
	return connectors.find((connector) => connector.catalog === app.id);
}

const isReady = (connector: PublicConnector | undefined) =>
	connector !== undefined &&
	connector.enabled &&
	connector.check.ok &&
	connector.auth.connected !== false;

export function AppConnectionCard({
	app,
	prompt,
	requestId,
	resolution,
	answering,
	old,
	store,
}: {
	app: CatalogEntry;
	prompt: string;
	requestId: string;
	resolution: InputResolution | undefined;
	answering: boolean;
	old: boolean;
	store: RoomStore;
}) {
	const [step, setStep] = useState<"ask" | "token" | "checking" | "waiting" | "connected">("ask");
	const [error, setError] = useState<string | null>(null);
	const signIn = useRef<{ tab: Window; expiresAt: number; checkedAt?: string } | null>(null);

	const connected = step === "connected" || resolution?.response?.optionId === "connected";
	const closed = resolution !== undefined;
	const needsToken = app.key.kind === "bearer";
	const signingIn = step === "waiting" && error === null;

	const finish = async () => {
		if (closed) {
			setStep("connected");
			await sendMessage(store, `I’ve connected ${app.label}.`);
			return;
		}
		const sent = await answerRequest(store, requestId, "connected", "");
		setStep(sent ? "connected" : "ask");
	};

	const showIfConnected = useEffectEvent(async () => {
		if (connected || old) return;
		const connector = await findConnector(app).catch(() => undefined);
		if (!isReady(connector)) return;
		if (closed) setStep("connected");
		else await finish();
	});
	useEffect(() => {
		void showIfConnected();
	}, []);

	const finishSignIn = useEffectEvent(finish);
	useEffect(() => {
		if (step !== "waiting" || connected) return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		const check = async () => {
			const connector = await findConnector(app).catch(() => undefined);
			if (stopped || signIn.current === null) return;
			if (isReady(connector)) {
				await finishSignIn();
				return;
			}
			signIn.current.checkedAt ??= connector?.check.at;
			const refused = connector !== undefined && connector.check.at !== signIn.current.checkedAt;
			const expired = Date.now() > signIn.current.expiresAt;
			if (expired || refused || signIn.current.tab.closed)
				setError(
					"Sign-in didn’t finish. The tab may have closed or the request expired. Try signing in again.",
				);
			if (expired) {
				setStep("ask");
				return;
			}
			// Keep checking after the tab looks closed: a provider's opener policy makes an open tab report that too.
			timer = setTimeout(() => void check(), CHECK_EVERY_MS);
		};
		void check();
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	}, [step, connected, app]);

	const sendToSignIn = async (tab: Window) => {
		const unreachable = `I couldn’t reach ${app.label}. Check your connection and try again.`;
		const fail = (message: string) => {
			tab.close();
			setError(message);
			setStep("ask");
		};

		try {
			const existing = await findConnector(app);
			if (existing?.enabled === false) {
				fail(`${app.label} is turned off in Connectors. Turn it on there, then try again.`);
				return;
			}
			const url = await signInAddress(app.id, existing?.id);
			if (url === null) {
				fail(unreachable);
				return;
			}
			tab.location.replace(url);
		} catch {
			fail(unreachable);
		}
	};

	const openSignIn = () => {
		if (signingIn && signIn.current?.tab.closed === false) {
			signIn.current.tab.focus();
			return;
		}
		// The tab has to open during the click, before the address is known, or the browser blocks it.
		const tab = window.open("", "_blank");
		if (tab === null) {
			setError(
				"Your browser blocked the sign-in tab. Allow pop-ups for this site, then try again.",
			);
			return;
		}
		tab.opener = null;
		tab.document.title = `Opening ${app.label}…`;
		tab.document.body.textContent = `Opening ${app.label}…`;
		signIn.current = { tab, expiresAt: Date.now() + SIGN_IN_EXPIRES_MS };
		setError(null);
		setStep("waiting");
		void sendToSignIn(tab);
	};

	const save = async (secret: string) => {
		const fail = (message: string) => {
			setError(message);
			setStep("ask");
		};
		setError(null);
		setStep("checking");
		try {
			const existing = await findConnector(app);
			if (existing?.enabled === false) {
				fail(`${app.label} is turned off in Connectors. Turn it on there, then try again.`);
				return;
			}
			const response =
				existing === undefined
					? await api("/bot/v1/connectors", {
							method: "POST",
							body: JSON.stringify({ catalog: app.id, key: { secret } }),
						})
					: await api(
							`/bot/v1/connectors/${encodeURIComponent(existing.id)}/${needsToken ? "key" : "check"}`,
							{ method: "POST", body: JSON.stringify({ secret }) },
						);
			const body = (await response.json()) as { connector?: PublicConnector; error?: string };
			if (isReady(body.connector)) {
				await finish();
				return;
			}
			fail(
				body.error === KEY_REFUSED
					? `${app.label} rejected the token. Check its permissions and expiration date, then try again.`
					: `I couldn’t reach ${app.label}. Check your connection and try again.`,
			);
		} catch {
			fail(`I couldn’t reach ${app.label}. Check your connection and try again.`);
		}
	};

	const connect = () => {
		if (app.key.kind === "oauth") openSignIn();
		else if (needsToken) {
			setError(null);
			setStep("token");
		} else void save("");
	};

	const submitToken = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		void save(String(new FormData(event.currentTarget).get("token")));
	};

	const backToRequest = () => {
		setError(null);
		setStep("ask");
	};

	const skip = () => {
		backToRequest();
		if (!closed) void answerRequest(store, requestId, "skip", "");
	};

	let description = prompt;
	let action = needsToken ? `Set up ${app.label}` : `Connect ${app.label}`;
	if (error !== null) {
		action = "Try again";
	} else if (signingIn) {
		description = `Finish signing in to ${app.label} in the other tab. I’ll continue here once you’re signed in.`;
		action = `Open ${app.label} again`;
	} else if (closed) description = `You can connect ${app.label} whenever you’re ready.`;

	return (
		<Card
			className={cn(
				"my-2 w-full max-w-98 self-start rounded-2xl px-4",
				old && "opacity-45 saturate-50",
			)}
		>
			<div className="flex items-center gap-3">
				<BrandMark brand={app.id} label={app.label} />
				<div className="min-w-0">
					<p className="font-semibold">{app.label}</p>
					<p className="text-muted-foreground">{app.detail}</p>
				</div>
			</div>

			{connected && (
				<p role="status" className="flex items-center gap-1.5 text-success">
					<CheckCircle2Icon className="size-4" />
					Connected
				</p>
			)}

			{!connected && step === "checking" && (
				<p role="status">Checking the connection to {app.label}…</p>
			)}

			{!connected && step === "token" && (
				<form className="flex flex-col gap-4" onSubmit={submitToken}>
					<p>
						{app.keyHelp}{" "}
						<a
							className="text-muted-foreground underline hover:text-foreground"
							href={app.keyUrl}
							target="_blank"
							rel="noopener noreferrer"
						>
							Get one ↗
						</a>
					</p>
					<Field>
						<FieldLabel htmlFor={`${requestId}-token`}>{app.keyLabel}</FieldLabel>
						<Input
							id={`${requestId}-token`}
							name="token"
							type="password"
							autoComplete="off"
							autoFocus
							required
						/>
						{app.gate === "writes" && (
							<p className="text-muted-foreground">Ask me first · Changes</p>
						)}
					</Field>
					<div className="flex items-center justify-between gap-2">
						<Button type="button" variant="ghost" onClick={backToRequest}>
							Cancel
						</Button>
						<Button type="submit">Connect {app.label}</Button>
					</div>
				</form>
			)}

			{!connected && (step === "ask" || step === "waiting") && (
				<>
					<div aria-live="polite" className="wrap-anywhere">
						<AnimatedCollapse>{error ? <p>{error}</p> : null}</AnimatedCollapse>
						<AnimatedCollapse>{!error ? <p>{description}</p> : null}</AnimatedCollapse>
					</div>
					{!old && (
						<div className="flex items-center gap-2">
							{signingIn && (
								<Button variant="ghost" onClick={backToRequest}>
									Cancel
								</Button>
							)}
							{!signingIn && (!closed || error !== null) && (
								<Button variant="ghost" disabled={answering} onClick={skip}>
									Not now
								</Button>
							)}
							<Button
								className="ml-auto"
								variant={error === null && (signingIn || closed) ? "secondary" : "default"}
								disabled={answering}
								onClick={connect}
							>
								{action}
							</Button>
						</div>
					)}
				</>
			)}
		</Card>
	);
}
