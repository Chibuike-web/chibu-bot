"use client";

import { LinkIcon, SendIcon, Unlink2Icon } from "lucide-react";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import { Field, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { api, errorMessage, isRecord, SignedOutError } from "./api";
import { shortWhen } from "./format";
import { Faint, PageBody, PageHeading } from "./usage-page";

/**
 * Settings → Telegram (docs/plan/telegram.md): paste a token from @BotFather,
 * open the pairing link on the phone, and HQ answers there. The server picks a
 * webhook or polling by itself (agent/lib/telegram.ts).
 */

type Status =
	| { readonly connected: false }
	| {
			readonly connected: true;
			readonly username: string;
			readonly name: string;
			readonly mode: "webhook" | "polling";
			readonly webhookUrl: string | null;
			readonly chat: { readonly name: string; readonly at: string } | null;
			readonly pairLink: string | null;
	  };

const asStatus = (body: unknown): Status | null =>
	isRecord(body) && typeof body.connected === "boolean" ? (body as unknown as Status) : null;

export function TelegramSection() {
	const [status, setStatus] = useState<Status | null>(null);
	const [token, setToken] = useState("");
	const [qr, setQr] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [note, setNote] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);

	const call = useCallback(
		async (
			path: string,
			method: string,
			body?: unknown,
			fallback = "Could not reach the server.",
		) => {
			setBusy(true);
			setError(null);
			try {
				const response = await api(path, {
					method,
					...(body === undefined ? {} : { body: JSON.stringify(body) }),
				});
				const answer: unknown = await response.json().catch(() => null);
				if (!response.ok) {
					setError(
						isRecord(answer) && typeof answer.error === "string"
							? answer.error
							: await errorMessage(response, fallback),
					);
					return null;
				}
				return answer;
			} catch (caught) {
				if (!(caught instanceof SignedOutError)) setError(fallback);
				return null;
			} finally {
				setBusy(false);
			}
		},
		[],
	);

	const load = useCallback(async () => {
		const next = asStatus(
			await call("/bot/v1/telegram", "GET", undefined, "Could not load Telegram."),
		);
		if (next !== null) setStatus(next);
	}, [call]);

	useEffect(() => {
		void load();
	}, [load]);

	// Waiting to be paired: look again every few seconds, so the page moves on when the phone opens the link.
	const waiting = status?.connected === true && status.chat === null;
	useEffect(() => {
		if (!waiting) return;
		const timer = window.setInterval(
			() =>
				void api("/bot/v1/telegram")
					.then(async (response) => {
						const next = asStatus(await response.json().catch(() => null));
						if (next !== null && next.connected && next.chat !== null) setStatus(next);
					})
					.catch(() => undefined),
			3_000,
		);
		return () => window.clearInterval(timer);
	}, [waiting]);

	const pairLink = status?.connected === true ? status.pairLink : null;
	useEffect(() => {
		if (pairLink === null) return setQr(null);
		let live = true;
		void QRCode.toString(pairLink, { type: "svg", margin: 1, width: 168 })
			.then((svg) => live && setQr(svg))
			.catch(() => undefined);
		return () => {
			live = false;
		};
	}, [pairLink]);

	const changeToken = (next: string) => {
		setToken(next);
		setError(null);
	};

	const connect = async () => {
		setNote(null);
		const next = asStatus(
			await call("/bot/v1/telegram", "POST", { token }, "Could not connect the bot."),
		);
		if (next === null) return;
		setToken("");
		setStatus(next);
	};

	const pairAgain = async () => {
		setNote(null);
		const next = asStatus(await call("/bot/v1/telegram/pair", "POST"));
		if (next !== null) setStatus(next);
	};

	const test = async () => {
		setNote(null);
		if ((await call("/bot/v1/telegram/test", "POST", undefined, "Could not send a test.")) !== null)
			setNote("Sent. It should be in the chat now.");
	};

	const disconnect = async () => {
		setNote(null);
		const next = asStatus(await call("/bot/v1/telegram", "DELETE"));
		if (next !== null) setStatus(next);
	};

	const tokenError = status?.connected === false ? error : null;
	const pageError = status?.connected === false ? null : error;

	return (
		<PageBody className="max-w-[760px]">
			<PageHeading title="Telegram" />
			<AnimatedCollapse gap={1.5}>
				{pageError ? (
					<p role="alert" className="m-0 px-1.5 text-sm text-destructive">
						{pageError}
					</p>
				) : null}
			</AnimatedCollapse>
			{note ? <p className="m-0 px-1.5 text-sm text-brand">{note}</p> : null}

			{status === null ? null : !status.connected ? (
				<div className="flex flex-col gap-3 px-1.5 py-4 text-sm">
					<ol className="m-0 flex list-decimal list-inside flex-col gap-1 p-0 text-muted-foreground">
						<li>
							In Telegram, open{" "}
							<a
								className="text-foreground underline"
								href="https://t.me/BotFather"
								target="_blank"
								rel="noreferrer"
							>
								@BotFather
							</a>{" "}
							and send <code>/newbot</code>. Pick any name.
						</li>
						<li>It answers with a token. Paste it here.</li>
					</ol>
					<form
						className="flex flex-col gap-2 sm:flex-row sm:items-start"
						onSubmit={(event) => {
							event.preventDefault();
							void connect();
						}}
					>
						<Field className="sm:flex-1">
							<Input
								value={token}
								onChange={(event) => changeToken(event.target.value)}
								placeholder="123456789:AA…"
								autoComplete="off"
								spellCheck={false}
								aria-label="Bot token"
								aria-invalid={tokenError !== null}
								className="font-mono text-sm"
							/>
							<AnimatedCollapse gap={0.5}>
								{tokenError ? <FieldError>{tokenError}</FieldError> : null}
							</AnimatedCollapse>
						</Field>
						<Button type="submit" disabled={busy || token.trim().length < 20}>
							<LinkIcon /> Connect
						</Button>
					</form>
				</div>
			) : (
				<section className="flex flex-col gap-2">
					<div className="flex flex-col text-sm">
						<div className="flex flex-col gap-2 border-b border-border px-1.5 py-4 sm:flex-row sm:items-center sm:gap-4">
							<div className="flex min-w-0 flex-1 flex-col gap-0.5">
								<b className="font-medium">
									{status.name} ·{" "}
									<a
										className="underline"
										href={`https://t.me/${status.username}`}
										target="_blank"
										rel="noreferrer"
									>
										@{status.username}
									</a>
								</b>
								<span className="text-sm text-muted-foreground">
									{status.mode === "webhook"
										? "Telegram sends messages to this deployment."
										: "This server asks Telegram for messages, so it needs no public address. It answers while the server runs."}
								</span>
							</div>
							<div className="flex flex-none items-center gap-2">
								{status.chat ? (
									<Button variant="secondary" disabled={busy} onClick={() => void test()}>
										<SendIcon /> Send a test
									</Button>
								) : null}
								<Button variant="ghost" disabled={busy} onClick={() => void disconnect()}>
									<Unlink2Icon /> Disconnect
								</Button>
							</div>
						</div>
						{status.chat === null ? (
							<div className="flex flex-col items-start gap-3 border-b border-border px-1.5 py-4 sm:flex-row sm:items-center sm:gap-5">
								{qr ? (
									<div
										className="flex-none overflow-hidden rounded-md bg-white p-1"
										aria-label="Pairing QR code"
										dangerouslySetInnerHTML={{ __html: qr }}
									/>
								) : null}
								<div className="flex min-w-0 flex-col gap-1">
									<b className="font-medium">Pair your phone</b>
									<span className="text-sm text-muted-foreground">
										Scan the code with your phone&apos;s camera, or open the link, then press Start
										in Telegram. Only that chat can talk to HQ.
									</span>
									<a
										className="break-all text-sm underline"
										href={status.pairLink ?? "#"}
										target="_blank"
										rel="noreferrer"
									>
										{status.pairLink}
									</a>
								</div>
							</div>
						) : (
							<div className="flex items-center gap-4 border-b border-border px-1.5 py-4">
								<div className="flex min-w-0 flex-1 flex-col gap-0.5">
									<b className="font-medium">Paired with {status.chat.name}</b>
									<span className="text-sm text-muted-foreground">
										Since {shortWhen(status.chat.at)}. Other chats are refused.
									</span>
								</div>
								<Button variant="ghost" disabled={busy} onClick={() => void pairAgain()}>
									Pair another chat
								</Button>
							</div>
						)}
					</div>
					<Faint className="px-1.5">Alerts follow your Notifications choices.</Faint>
				</section>
			)}
		</PageBody>
	);
}
