"use client";

import type { InputRequest } from "../asks";
import { EyeIcon, Maximize2Icon, Minimize2Icon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type * as React from "react";

import { Button } from "@/components/ui/button";
import { Tabs, TabsIndicator, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

import { api, errorMessage, isRecord, SignedOutError } from "../api";
import { Avatar } from "../avatar";
import { PRESENCE_LABEL } from "../format";
import { roomStore, type RoomSnapshot } from "../room-store";
import type { Member } from "../types";
import { BrowserApp, type ScreenStatus } from "./browser-app";
import { botPath } from "./connection";
import { FilesApp } from "./files-app";

/** Control lapses on the server if these stop, so a closed tab never leaves a Bot stuck. */
const HEARTBEAT_MS = 30_000;

const isTakeover = (request: InputRequest) =>
	request.kind === "tool-approval" &&
	/(^|__)request_takeover$/.test(request.action?.toolName ?? "");

/**
 * The takeover request this visit answers: the one the card named, or the
 * Bot's latest unanswered request in the thread its handover points at. The
 * thread's copy of an id carries a task prefix the Bot's own copy lacks.
 */
function pendingTakeover(
	room: RoomSnapshot,
	member: Member,
	preferred: string | null,
): InputRequest | null {
	// Requests raised inside a Bot's work never report their resolution on the
	// thread's stream; the board remembers the ones a person answered.
	const answered = (request: InputRequest) =>
		room.resolutions.has(request.requestId) || member.answered[request.requestId] !== undefined;
	if (preferred !== null) {
		const named = room.asks.get(preferred);
		if (named !== undefined && !answered(named)) return named;
	}
	// Otherwise only the handover the server holds counts: old requests in the
	// thread's history are not a reason to interrupt anyone.
	const handover = member.computer.handover;
	if (handover === null) return null;
	return (
		[...room.asks.values()].find(
			(request) =>
				isTakeover(request) &&
				!answered(request) &&
				(request.requestId === handover.requestId ||
					request.originId === handover.requestId ||
					request.requestId.endsWith(`:${handover.requestId}`)),
		) ?? null
	);
}

/**
 * The team's computer, the way Grok Bot shows it: its one screen, live, with
 * the browser, files, and terminal inside it, opened from any thread. Opening
 * it watches whichever Bot is at work. When a Bot needs a person for one step,
 * the screen says so; take control, do the step, and return control, and the
 * Bot carries on with the sign-in you made, as does every other Bot.
 * It docks beside the chat, or above it where the window is narrow, and
 * expands to fill the app.
 */
export function ComputerView({
	member,
	user,
	requestId,
	dock,
	onClose,
}: {
	member: Member;
	user: string;
	/** The Bot's takeover request this visit was opened for, if any. */
	requestId: string | null;
	dock: "side" | "top";
	onClose: () => void;
}) {
	const [full, setFull] = useState(false);
	const fullNow = useRef(full);
	fullNow.current = full;
	const [controlling, setControlling] = useState(() => member.computer.control?.by === user);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [note, setNote] = useState("");
	const [tab, setTab] = useState<"screen" | "files">("screen");
	const [screen, setScreen] = useState<ScreenStatus>("connecting");
	/** A click on the screen while only watching asks before taking the computer over. */
	const [asking, setAsking] = useState(false);
	const controllingNow = useRef(controlling);
	controllingNow.current = controlling;
	const askingNow = useRef(asking);
	askingNow.current = asking;

	const handover = member.computer.handover;
	const store = roomStore(handover?.room ?? member.room);
	const room = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
	const request = pendingTakeover(room, member, requestId);
	const waiting = handover !== null || request !== null;

	const control = member.computer.control;
	const heldByOther = control !== null && control.by !== user;
	const post = (path: string, body: Record<string, unknown> = {}) =>
		api(botPath(member.id, path), { method: "POST", body: JSON.stringify(body) });

	const take = async () => {
		setAsking(false);
		setBusy(true);
		setError(null);
		try {
			const response = await post(
				"computer/control",
				request === null ? {} : { requestId: request.requestId },
			);
			if (response.ok) setControlling(true);
			else setError(await errorMessage(response, "Could not take control."));
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError("Could not take control.");
		} finally {
			setBusy(false);
		}
	};

	/** Returns control. If the Bot asked for this, approving its request is what tells it to carry on. */
	const returnControl = async () => {
		setBusy(true);
		setError(null);
		try {
			const response = await post(
				"computer/handback",
				note.trim() === "" ? {} : { note: note.trim() },
			);
			if (!response.ok) {
				setError(await errorMessage(response, "Could not return control."));
				return;
			}
			setControlling(false);
			setNote("");
			const body: unknown = await response.json().catch(() => null);
			const serverId = isRecord(body) && typeof body.requestId === "string" ? body.requestId : null;
			const target =
				request ??
				(serverId === null
					? null
					: ([...room.asks.values()].find(
							(ask) => ask.requestId === serverId || ask.requestId.endsWith(`:${serverId}`),
						) ?? null));
			if (target !== null && !room.resolutions.has(target.requestId)) {
				await store.answer(target.requestId, "approve", "");
				onClose();
			}
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError("Could not return control.");
		} finally {
			setBusy(false);
		}
	};

	const skip = async () => {
		if (request === null) return;
		const option =
			request.options?.find((entry: { id: string }) => entry.id !== "approve")?.id ?? "deny";
		setBusy(true);
		try {
			await store.answer(request.requestId, option, "");
		} finally {
			setBusy(false);
		}
	};

	useEffect(() => {
		if (!controlling) return;
		const timer = window.setInterval(() => {
			void (async () => {
				try {
					const response = await post("computer/control/heartbeat");
					if (!response.ok) {
						setControlling(false);
						setError(await errorMessage(response, "Your control ended."));
					}
				} catch {
					// The next beat tries again; the lease outlasts a missed one.
				}
			})();
		}, HEARTBEAT_MS);
		return () => window.clearInterval(timer);
		// `post` only closes over the Bot id.
		// oxlint-disable-next-line react/exhaustive-deps
	}, [controlling, member.id]);

	// Watching counts as use: the screen is not stopped for being idle while it is open here.
	useEffect(() => {
		const beat = () => void post("computer/viewing").catch(() => undefined);
		beat();
		const timer = window.setInterval(beat, HEARTBEAT_MS);
		return () => window.clearInterval(timer);
		// oxlint-disable-next-line react/exhaustive-deps
	}, [member.id]);

	const close = () => {
		if (controllingNow.current) void post("computer/release").catch(() => undefined);
		onClose();
	};

	const openSettings = () => {
		close();
		window.location.hash = "settings/team-computer";
	};

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			// While in control, Escape belongs to the page.
			if (event.key !== "Escape" || controllingNow.current) return;
			if (askingNow.current) setAsking(false);
			else if (fullNow.current) setFull(false);
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, []);

	const state = member.status === "paused" ? "Paused" : PRESENCE_LABEL[member.presence];
	const down = screen === "error" || screen === "starting";
	const status = controlling
		? "You're in control"
		: heldByOther
			? `${control.by} has control`
			: screen === "error"
				? "Off"
				: screen === "starting"
					? "Starting"
					: `${state}${member.action ? ` · ${member.action}` : ""}`;
	const reason =
		handover?.reason ?? (request ? String(request.action?.input?.reason ?? request.prompt) : null);
	const returnLabel = member.kind === "hq" ? "Return control" : `Return control to ${member.name}`;
	// Whoever is on the computer right now: the Bot whose thread this is, when it is mid-job.
	const working = member.kind === "bot" && member.computer.active ? member.name : null;

	/** Clicking the picture while watching: the Bot that asked gets you straight in; otherwise ask first. */
	const onScreenClick = () => {
		if (controlling || busy) return;
		if (heldByOther) return;
		if (waiting) void take();
		else setAsking(true);
	};

	const view = full ? tab : "screen";
	const fills = full || dock === "side";

	return (
		<div
			className={cn(
				"computer flex flex-col overflow-hidden text-foreground",
				full
					? "fixed inset-0 z-50 animate-computer-overlay-in bg-background"
					: dock === "side"
						? "absolute inset-y-0 right-0 w-(--panel-width) border-l border-border bg-panel"
						: "mx-4 rounded-3xl bg-panel ring-1 ring-border max-[760px]:mx-3",
			)}
			role={full ? "dialog" : "region"}
			aria-modal={full ? "true" : undefined}
			aria-label="Team computer"
		>
			<header className="flex h-14 flex-none items-center gap-3 border-b border-border pr-3 pl-4 max-[500px]:gap-2">
				<div className="flex min-w-0 flex-1 items-center gap-2.5">
					<Avatar member={member} size={24} />
					<b className="text-sm font-medium whitespace-nowrap max-[500px]:hidden">Team computer</b>
					<span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
						<i
							className={cn(
								"size-1.5 flex-none rounded-full bg-muted-foreground/50",
								screen === "error" && "bg-destructive",
								screen === "starting" && "bg-warning",
								(screen === "live" || screen === "relay") && "bg-success",
							)}
						/>
						<span className="truncate">{status}</span>
					</span>
				</div>
				{full ? (
					<Tabs
						value={tab}
						onValueChange={(value) => setTab(value as "screen" | "files")}
						className="flex-none"
					>
						<TabsList
							aria-label="View"
							className="relative gap-0.5 rounded-xl bg-muted p-1 group-data-horizontal/tabs:h-9"
						>
							<TabsTrigger
								value="screen"
								className="relative z-1 h-7 rounded-lg px-3 text-sm text-muted-foreground hover:text-foreground data-active:bg-transparent data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:bg-transparent"
							>
								Screen
							</TabsTrigger>
							<TabsTrigger
								value="files"
								className="relative z-1 h-7 rounded-lg px-3 text-sm text-muted-foreground hover:text-foreground data-active:bg-transparent data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:bg-transparent"
							>
								Files
							</TabsTrigger>
							<TabsIndicator className="rounded-lg bg-selected" />
						</TabsList>
					</Tabs>
				) : null}
				<div className={cn("flex min-w-0 justify-end gap-0.5", full ? "flex-1" : "flex-none")}>
					<Button
						variant="ghost"
						size="icon"
						className="size-8 rounded-lg text-muted-foreground hover:text-foreground"
						aria-label={full ? "Back beside the chat" : "Full screen"}
						title={full ? "Back beside the chat" : "Full screen"}
						onClick={() => setFull(!full)}
					>
						{full ? <Minimize2Icon /> : <Maximize2Icon />}
					</Button>
					<Button
						variant="ghost"
						size="icon"
						className="size-8 rounded-lg text-muted-foreground hover:text-foreground"
						aria-label="Close"
						title="Close"
						onClick={close}
					>
						<XIcon />
					</Button>
				</div>
			</header>

			{error ? (
				<p className="m-0 flex-none border-b border-border px-4 py-2 text-sm text-destructive">
					{error}
				</p>
			) : null}

			{waiting && !controlling ? (
				<div
					className="flex flex-none flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-warning/12 px-4 py-2.5 text-sm"
					role="alert"
				>
					<Avatar member={member} size={20} />
					<span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
						<b className="font-medium">{`${member.name} needs you`}</b>
						{reason ? <span className="text-muted-foreground"> · {reason}</span> : null}
					</span>
					{request ? (
						<Button variant="secondary" size="sm" disabled={busy} onClick={() => void skip()}>
							Skip
						</Button>
					) : null}
				</div>
			) : null}

			<div
				className={cn(
					"relative flex min-h-0 flex-col items-center",
					fills ? "flex-1 justify-center gap-4 [container-type:size]" : "gap-3",
					full && dock === "side" ? "p-6" : "p-4",
					!fills && "max-[760px]:p-3",
					full && "max-[760px]:gap-0 max-[760px]:p-0",
				)}
			>
				<div
					className={cn(
						"flex w-full flex-col items-center gap-3",
						full && "max-[760px]:my-auto max-[760px]:px-3",
						view === "files" && "invisible",
					)}
				>
					<div
						className={cn(
							"relative aspect-[16/10] overflow-hidden rounded-lg",
							fills ? "w-[min(100%,calc((100cqh-56px)*1.6))]" : "w-full",
							full && "max-[760px]:w-[min(100%,calc((100cqh-85px)*1.6))]",
							controlling && "ring-2 ring-brand",
						)}
					>
						<BrowserApp
							member={member}
							controlling={controlling}
							onStatus={setScreen}
							onSettings={openSettings}
							onControlLost={(reason) => {
								setControlling(false);
								setError(`${reason} Take control again to keep going.`);
							}}
						/>

						{controlling || down ? null : (
							// Watching is view-only, so a click on the picture would otherwise do nothing at all.
							<div
								className="absolute inset-0 cursor-default"
								role="button"
								tabIndex={-1}
								aria-label="Take control of the computer"
								title={heldByOther ? `${control.by} has control` : "Click to take control"}
								onClick={onScreenClick}
							/>
						)}

						{asking && !controlling && !down ? (
							<HandoverCard
								className="top-1/2 -translate-y-1/2"
								role="alertdialog"
								aria-modal="true"
								aria-label="Take control?"
							>
								<HandoverHead member={member}>
									{working === null
										? "Take control of the computer?"
										: `${working} is working right now`}
								</HandoverHead>
								<p className="mt-2 mb-0 [overflow-wrap:anywhere]">
									{working === null
										? "Your mouse and keyboard go straight to the computer until you return control."
										: `Taking control pauses ${working}'s browser actions until you return control. Anything you sign in to stays signed in for the team.`}
								</p>
								<div className="mt-3 flex gap-2">
									<Button size="sm" disabled={busy} autoFocus onClick={() => void take()}>
										Take control
									</Button>
									<Button
										variant="secondary"
										size="sm"
										disabled={busy}
										onClick={() => setAsking(false)}
									>
										Keep watching
									</Button>
								</div>
							</HandoverCard>
						) : null}
					</div>
					{full ? (
						<p className="m-0 hidden text-sm leading-normal text-faint max-[760px]:portrait:block">
							Turn your phone sideways for a bigger view
						</p>
					) : null}
				</div>

				<div
					className={cn(
						"flex max-w-full flex-none justify-center",
						full &&
							"max-[760px]:w-full max-[760px]:border-t max-[760px]:border-border max-[760px]:px-3 max-[760px]:pt-3 max-[760px]:pb-[max(20px,env(safe-area-inset-bottom))]",
						(view === "files" || down) && !controlling && "hidden",
					)}
				>
					<div
						className="flex max-w-full animate-computer-pill-in items-center gap-1 rounded-full bg-popover p-1 text-popover-foreground shadow-[0_8px_24px_rgb(0_0_0/40%),0_0_0_1px_var(--border)]"
						role="group"
						aria-label="Control"
					>
						{controlling ? (
							<>
								<span className="inline-flex flex-none items-center gap-2 pr-3 pl-2.5 text-sm whitespace-nowrap text-muted-foreground">
									<i className="size-2 animate-computer-live rounded-full bg-brand" />
									You&apos;re in control
								</span>
								<input
									className="h-8 w-[220px] min-w-0 rounded-full border-0 bg-secondary px-3 text-sm text-foreground placeholder:text-faint focus:outline-2 focus:outline-brand max-[500px]:hidden"
									value={note}
									placeholder={
										waiting ? `Tell ${member.name} what you did` : "Note for the Bot (optional)"
									}
									aria-label={`Note for ${member.name}`}
									onChange={(event) => setNote(event.target.value)}
									onKeyDown={(event) => event.stopPropagation()}
								/>
								<PillAction
									className="flex-none"
									disabled={busy}
									onClick={() => void returnControl()}
								>
									{returnLabel}
								</PillAction>
							</>
						) : (
							<>
								<span className="inline-flex items-center gap-2 pr-3 pl-2.5 text-sm whitespace-nowrap text-muted-foreground">
									<EyeIcon className="size-3.5" />
									{heldByOther ? `${control.by} has control` : "Watching"}
								</span>
								<PillAction
									disabled={busy || heldByOther}
									title={heldByOther ? `${control.by} has control` : "Use this computer yourself"}
									onClick={() => void take()}
								>
									Take control
								</PillAction>
							</>
						)}
					</div>
				</div>
				{view === "files" ? <FilesApp onSettings={openSettings} /> : null}
			</div>
		</div>
	);
}

/** A card over the screen: a Bot that needs you, or the question before taking control. */
function HandoverCard({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			className={cn(
				"absolute left-1/2 w-[min(92%,440px)] -translate-x-1/2 rounded-3xl border border-border bg-popover/95 p-4 text-sm shadow-float",
				className,
			)}
			{...props}
		/>
	);
}

function HandoverHead({ member, children }: { member: Member; children: React.ReactNode }) {
	return (
		<div className="flex items-center gap-2">
			<Avatar member={member} size={22} />
			<b className="text-sm font-medium">{children}</b>
		</div>
	);
}

/** The dark action at the end of the control pill. */
function PillAction({ className, ...props }: React.ComponentProps<typeof Button>) {
	return (
		<Button
			className={cn(
				"h-8 rounded-full bg-primary px-3.5 text-sm text-primary-foreground hover:bg-primary/90 active:scale-96",
				className,
			)}
			{...props}
		/>
	);
}
