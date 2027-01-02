import { CAUGHT_UP, textOfParts, textOfValue, type ThreadEvent } from "../../agent/lib/events";
import { NO_IMAGES } from "../../agent/lib/gateway-errors";
import { jobFailure, lostConnection } from "../../agent/lib/job-failure";
import { type Offer, saysYes } from "../../agent/lib/offer";

import {
	api,
	errorMessage,
	isRecord,
	redirectToLogin,
	redirectToWelcome,
	SignedOutError,
	workspaceHeaders,
} from "./api";
import {
	askOf,
	type InputRequest,
	type InputResolution,
	resolutionOf,
	type SeenCall,
} from "./asks";
import { withoutEmoji } from "./format";
import { spoke } from "./voice";
import type { ActivityEvent, Member } from "./types";

/** How long a sent message may go unacknowledged by its thread before the console says so. */
/** How long a sent message may go without a turn before the thread is restarted; a little past the server's own grace. */
const NO_REPLY_MS = 50_000;

/** HQ's desk, as `agent/lib/rooms.ts` names it. */
const HQ_ROOM_NAME = "desk";

/** The glyph a notice wears; the transcript draws each with its lucide icon. */
export type NoticeIcon =
	| "alert"
	| "branch"
	| "check"
	| "clock"
	| "dot"
	| "folder"
	| "mail"
	| "monitor"
	| "person"
	| "plug"
	| "x";

export interface Notice {
	readonly icon: NoticeIcon;
	readonly label: string;
	readonly detail?: string;
	readonly tone?: "error";
	/** Something the person can do about it, offered as a button. */
	readonly action?: "start-over" | "open-connectors" | "open-models" | "try-again" | "try-later";
	readonly resend?: string | undefined;
	/** A teammate's face to show in place of the icon, by id or name. */
	readonly face?: string;
	/** The job it is about, when it is about one. */
	readonly jobId?: string;
	/** A small line rather than a notice, such as what was just remembered. */
	readonly quiet?: true;
}

export function failureNotice(message: string): Omit<Notice, "icon"> {
	if (/generation-bound delivery/.test(message)) {
		return {
			label: "This chat can't continue",
			detail: "Start it over to keep talking. Your team, finished work and memory stay.",
			tone: "error",
			action: "start-over",
		};
	}
	if (/rejected the provided API key/i.test(message)) {
		return {
			label: "Can't reach the AI model",
			detail: "The AI key on this server isn't working. Replace it, then send your message again.",
			tone: "error",
		};
	}
	// AI Gateway's own refusals (see explainGatewayError in agent/lib/models.ts), said plainly.
	if (/quota_for_entity_exceeded|\b402\b[^]*\bbudget\b/i.test(message)) {
		return {
			label: "AI budget used up",
			detail: "Raise it in your Vercel dashboard, or wait for it to reset.",
			tone: "error",
		};
	}
	if (
		/no_[a-z_]*providers_available|\bno\b[^.]*\bproviders\b[^.]*\bavailable\b|\bno provider for\b.*?\bsupports the requested\b/i.test(
			message,
		)
	) {
		const model = /\bfor (?:model:\s*)?([\w-]+\/[\w./:-]*[\w-])/i.exec(message)?.[1];
		return {
			label: "This model isn't available",
			detail: `${model ?? "It"} can't be used with your data controls. Choose another model.`,
			tone: "error",
			action: "open-models",
		};
	}
	if (NO_IMAGES.test(message)) {
		return {
			label: "This model can't see the screen",
			detail: "Bots need to see the browser to use it. Choose a model that can read images.",
			tone: "error",
			action: "open-models",
		};
	}
	if (/saved settings could not be read/i.test(message)) {
		return {
			label: "Your settings didn't load",
			detail: "Nothing was sent to the AI model. Wait a minute, then try again.",
			tone: "error",
			action: "try-later",
		};
	}
	if (/free tier/i.test(message)) {
		return {
			label: "This model needs a paid plan",
			detail: "Choose a free model to keep going.",
			tone: "error",
			action: "open-models",
		};
	}
	if (/rate limit exceeded|rate-limited the request/i.test(message)) {
		return {
			label: "Too many requests right now",
			detail: "Wait a minute, then try again.",
			tone: "error",
			action: "try-later",
		};
	}
	if (lostConnection(message)) {
		return {
			label: "Connection problem",
			detail: "Check your internet connection and try again.",
			tone: "error",
			action: "try-again",
		};
	}
	return { label: "Something went wrong", detail: "Send your message again.", tone: "error" };
}

export function computerProblem(error: string): string {
	if (/backup limit/.test(error))
		return "Its files are too big to back up. Raise the limit in settings.";
	if (/^Could not back up/.test(error)) return "Its latest files couldn't be backed up.";
	if (/^Could not restore/.test(error))
		return "Its files couldn't be brought back from the backup.";
	return "It can't start. Check its settings.";
}

export function headline(event: ActivityEvent): { title: string; detail: string } {
	if (event.kind === "computer.failed")
		return { title: "The team computer has a problem", detail: computerProblem(event.text) };
	if (event.kind === "job.failed" && event.jobId == null) {
		const notice = failureNotice(event.text);
		return { title: notice.label, detail: notice.detail ?? "" };
	}
	if (event.kind === "job.failed")
		return {
			title: /"([^"]+)"/.exec(event.text)?.[1] ?? "A job",
			detail: `Couldn't finish it. ${jobFailure(event.text)}`,
		};
	const text = withoutEmoji(event.text);
	const quoted = /"([^"]{2,80})"/.exec(text)?.[1];
	if (quoted === undefined)
		return { title: text.length > 70 ? `${text.slice(0, 68)}…` : text, detail: "" };
	const detail = text.startsWith(`"${quoted}" `)
		? text.slice(quoted.length + 3)
		: text.replace(`"${quoted}"`, "it").trim();
	return { title: quoted, detail: detail.charAt(0).toUpperCase() + detail.slice(1) };
}

export type RoomItem =
	| {
			readonly kind: "you" | "bot";
			readonly key: string;
			readonly renderKey?: string;
			readonly at: string;
			readonly text: string;
			/** A job's result, shown here but not said in this thread, so the thread can't go back to it. */
			readonly fromJob?: boolean;
	  }
	/** A teammate's message to this thread's member (see `agent/lib/teammail.ts`). */
	| {
			readonly kind: "peer";
			readonly key: string;
			readonly at: string;
			readonly from: string;
			readonly text: string;
	  }
	| ({ readonly kind: "notice"; readonly key: string; readonly at: string } & Notice)
	| { readonly kind: "ask"; readonly key: string; readonly at: string; readonly requestId: string }
	| {
			readonly kind: "offer" | "joined";
			readonly key: string;
			readonly at: string;
			readonly callId: string;
	  };

export interface OfferCard extends Offer {
	readonly requestId: string | null;
	readonly unticked: ReadonlySet<string>;
	readonly outcome: "open" | "joined" | "declined" | "replaced";
}

export interface StepsItem {
	readonly kind: "steps";
	readonly key: string;
	readonly at: string;
	readonly jobId: string | null;
	readonly events: readonly ActivityEvent[];
}

export interface JobItem {
	readonly kind: "job";
	readonly key: string;
	readonly at: string;
	readonly jobId: string | null;
	readonly botId: string | null;
	readonly title: string;
	readonly failed: boolean;
	readonly text: string;
	readonly retried: boolean;
}

export interface Outgoing {
	readonly message: string;
	readonly at: string;
}

export interface Unsent extends Outgoing {
	readonly reason: string | null;
}

/** `old` marks what was said after a message the thread later went back to: still readable, on the old branch. */
export type TimelineItem = (RoomItem | StepsItem | JobItem) & { readonly old?: boolean };

const TOOL_WORDS: Readonly<Record<string, string>> = {
	hire_bot: "Hiring",
	connect_app: "Connecting an app",
	assign_job: "Writing the brief",
	run_job: "Starting the job",
	job_status: "Checking the job",
	list_jobs: "Looking at the work",
	list_bots: "Reading the roster",
	activity_feed: "Reading what happened",
	update_bot: "Updating the Bot",
	retire_bot: "Retiring a Bot",
	cancel_job: "Cancelling the job",
	ask_question: "Asking you",
	request_takeover: "Asking you to take over",
	browse: "Opening a page",
	page_click: "Clicking",
	page_fill: "Typing",
	page_tools: "Looking for page tools",
	page_tool: "Using a page tool",
	task_update: "Checking in",
};

export function humanTool(name: string): string {
	const bare = name.split("__").pop() ?? name;
	return (
		TOOL_WORDS[bare] ?? bare.replaceAll("_", " ").replace(/^\w/, (first) => first.toUpperCase())
	);
}

/** A teammate's note as it arrived: who sent it and what they said, without the guidance for the reader. */
export function teammateNote(text: string): { from: string; text: string } | null {
	const match = /^Teammate message from (.+?) \[mail_[a-z0-9]+\]:\n([\s\S]*)$/.exec(text);
	if (match === null) return null;
	const body = (match[2] ?? "").replace(/\n\n— If [\s\S]*$/, "").trim();
	return { from: match[1] ?? "A teammate", text: body };
}

/** Messages the runtime wrote into the room: the dispatcher, the standup, task notices. */
export function systemNotice(text: string): Notice | null {
	const due = /^Job (job_[a-z0-9]+) is due: "([\s\S]*)"\./.exec(text);
	if (due) return { icon: "clock", label: "Due now", detail: due[2] ?? "", jobId: due[1] ?? "" };
	if (/^Background task \S+ .*is completed\./.test(text)) {
		const job = /"jobId":"(job_[a-z0-9]+)"/.exec(text)?.[1];
		return { icon: "check", label: "Work came back", ...(job === undefined ? {} : { jobId: job }) };
	}
	if (/^Background task \S+ .*failed\./.test(text))
		return { icon: "alert", label: "Work failed", tone: "error" };
	if (/^Background task \S+ .*needs authorization\./.test(text))
		return { icon: "alert", label: "Needs a sign-in" };
	if (/^Background task /.test(text)) return { icon: "dot", label: "Progress update" };
	// A routine's run reports after each cycle; HQ relays what is new (see run_job).
	if (text.startsWith("Routine report:")) return { icon: "clock", label: "Routine ran" };
	if (text.startsWith("Write the daily standup")) return { icon: "clock", label: "Daily standup" };
	return null;
}

const text = (value: unknown): string | undefined =>
	typeof value === "string" ? value : undefined;

/** The event a successful tool call represents in the transcript, if any. */
export function actionNotice(toolName: string, output: unknown): Notice | null {
	if (!isRecord(output)) return null;
	const bot = isRecord(output.bot) ? output.bot : {};
	const job = isRecord(output.job) ? output.job : {};
	switch (toolName.split("__").pop()) {
		case "assign_job":
			if (output.assigned !== true) return null;
			return typeof job.everyMinutes === "number"
				? { icon: "clock", label: "Created Routine", detail: text(job.title) ?? "" }
				: {
						icon: "folder",
						label:
							bot.pickedBy === "named" || bot.pickedBy === "fit"
								? `Handed to ${text(bot.name) ?? "a teammate"}`
								: "Took it on",
						detail: text(job.title) ?? "",
						...(text(bot.id) === undefined ? {} : { face: text(bot.id) }),
						...(text(job.id) === undefined ? {} : { jobId: text(job.id) }),
					};
		case "update_bot":
			return output.updated === true
				? { icon: "person", label: "Updated", detail: text(bot.name) ?? "" }
				: null;
		case "cancel_job":
			return output.cancelled === true
				? { icon: "x", label: "Cancelled", detail: text(job.title) ?? "" }
				: null;
		case "message_teammate":
			return output.sent === true
				? {
						icon: "mail",
						label: `Messaged ${text(output.to) ?? "a teammate"}`,
						...(text(output.to) === undefined ? {} : { face: text(output.to) }),
					}
				: null;
		case "retire_bot":
			return output.retired === true ? { icon: "person", label: "Retired a Bot" } : null;
		default:
			return null;
	}
}

const isHire = (call: SeenCall | undefined): boolean => call?.name.split("__").pop() === "hire_bot";

function requestFailure(error: unknown): string {
	return error instanceof TypeError
		? "Check your connection and try again."
		: "Something went wrong. Try again in a moment.";
}

export interface RoomState {
	readonly items: readonly RoomItem[];
	readonly drafts: ReadonlyMap<string, string>;
	readonly asks: ReadonlyMap<string, InputRequest>;
	readonly resolutions: ReadonlyMap<string, InputResolution>;
	readonly calls: ReadonlyMap<string, SeenCall>;
	readonly offers: ReadonlyMap<string, OfferCard>;
	readonly joinedCalls: readonly string[];
	readonly parts: ReadonlyMap<string, string>;
	readonly signIns: ReadonlyMap<string, string>;
	readonly answering: ReadonlySet<string>;
	readonly optimistic: readonly (Outgoing & { readonly renderKey: string })[];
	readonly unsent: readonly Unsent[];
	readonly live: boolean;
	readonly liveLabel: string | null;
	readonly loaded: boolean;
	readonly terminal: boolean;
	readonly awaitingJob: boolean;
}

export interface RoomStore {
	readonly room: string;
	nextSendId: number;
	state: RoomState;
	seen: Set<string>;
	unanswered: Map<string, ReturnType<typeof setTimeout>>;
	sessionIds: string | null;
	// null means the conversation on screen is from an old stream. Rebuild it when the new one arrives.
	cursor: number | null;
	idle: number;
	controller: AbortController | null;
	wake: (() => void) | null;
	prewarmed: boolean;
	listeners: Set<() => void>;
	emitQueued: boolean;
}

function initialState(): RoomState {
	return {
		items: [],
		drafts: new Map(),
		asks: new Map(),
		resolutions: new Map(),
		calls: new Map(),
		offers: new Map(),
		joinedCalls: [],
		parts: new Map(),
		signIns: new Map(),
		answering: new Set(),
		optimistic: [],
		unsent: [],
		live: false,
		liveLabel: null,
		loaded: false,
		terminal: false,
		awaitingJob: false,
	};
}

export function createRoomStore(room: string): RoomStore {
	return {
		room,
		state: initialState(),
		seen: new Set(),
		unanswered: new Map(),
		sessionIds: null,
		cursor: 0,
		nextSendId: 0,
		idle: 0,
		controller: null,
		wake: null,
		prewarmed: false,
		listeners: new Set(),
		emitQueued: false,
	};
}

const stores = new Map<string, RoomStore>();

export function roomStore(room: string): RoomStore {
	let store = stores.get(room);
	if (store === undefined) {
		store = createRoomStore(room);
		stores.set(room, store);
	}
	return store;
}

export function subscribeRoom(store: RoomStore, listener: () => void): () => void {
	store.listeners.add(listener);
	void follow(store);
	return () => {
		store.listeners.delete(listener);
		if (store.listeners.size > 0) return;
		store.controller?.abort();
		store.wake?.();
	};
}

export function getRoomState(store: RoomStore): RoomState {
	return store.state;
}

function updateRoom(store: RoomStore, state: RoomState): void {
	if (state === store.state) return;
	store.state = state;
	if (store.emitQueued) return;
	store.emitQueued = true;
	queueMicrotask(() => {
		store.emitQueued = false;
		for (const listener of store.listeners) listener();
	});
}

export function prewarmRoom(store: RoomStore): void {
	if (store.prewarmed || store.sessionIds !== null) return;
	store.prewarmed = true;
	void api(`/bot/v1/rooms/${encodeURIComponent(store.room)}/prewarm`, { method: "POST" }).catch(
		() => undefined,
	);
}

export function resendMessage(store: RoomStore, unsent: Unsent): Promise<void> {
	updateRoom(store, {
		...store.state,
		unsent: store.state.unsent.filter((entry) => entry !== unsent),
	});
	return sendMessage(store, unsent.message);
}

export function retryReply(store: RoomStore, message: string): Promise<void> {
	if (endsWithFailedReply(store.state.items, message))
		updateRoom(store, { ...store.state, items: store.state.items.slice(0, -2) });
	return sendMessage(store, message);
}

function endsWithFailedReply(items: readonly RoomItem[], message: string): boolean {
	const failed = items.at(-1);
	return failed?.kind === "notice" && failed.resend === message;
}

export function tickOffer(store: RoomStore, callId: string, botId: string, checked: boolean): void {
	const { state } = store;
	const offer = state.offers.get(callId);
	if (offer === undefined) return;
	const unticked = new Set(offer.unticked);
	if (checked) unticked.delete(botId);
	else unticked.add(botId);
	const offers = new Map(state.offers).set(callId, { ...offer, unticked });
	updateRoom(store, { ...state, offers });
}

function selectedHire(state: RoomState, message: string) {
	const offer = [...state.offers.values()].find(
		({ outcome, bots, unticked }) => outcome === "open" && bots.some((bot) => unticked.has(bot.id)),
	);
	if (!offer || offer.requestId === null || state.answering.has(offer.requestId)) return null;
	const ticked = offer.bots.filter((bot) => !offer.unticked.has(bot.id));
	const names = ticked.map((bot) => bot.name);
	if (!saysYes(message, names)) return null;
	return { requestId: offer.requestId, botIds: ticked.map((bot) => bot.id) };
}

export async function sendMessage(store: RoomStore, message: string): Promise<void> {
	const at = new Date().toISOString();
	const hire = selectedHire(store.state, message);
	if (hire) {
		if (hire.botIds.length === 0) {
			updateRoom(store, {
				...store.state,
				unsent: [
					...store.state.unsent,
					{ message, at, reason: "Tick the Bots you want to hire first." },
				],
			});
		} else {
			await answerRequest(store, hire.requestId, "hire", hire.botIds.join(" "));
		}
		return;
	}
	const outgoing = { message, at, renderKey: `sending:${store.nextSendId++}` };
	updateRoom(store, {
		...store.state,
		optimistic: [...store.state.optimistic, outgoing],
		loaded: true,
		terminal: false,
	});
	try {
		const response = await api(`/bot/v1/rooms/${encodeURIComponent(store.room)}/messages`, {
			method: "POST",
			body: JSON.stringify({ message }),
		});
		if (!response.ok) throw new Error(await errorMessage(response, "Could not send"));
		const sent: unknown = await response.json().catch(() => null);
		const sessionId =
			typeof sent === "object" &&
			sent !== null &&
			typeof (sent as { sessionId?: unknown }).sessionId === "string"
				? (sent as { sessionId: string }).sessionId
				: null;
		// The message went into a different session than the one being read (after a
		// branch, or once the server moved a stranded thread on): the open stream will
		// never carry the reply, so read the room again from its start.
		if (
			sessionId !== null &&
			store.sessionIds !== null &&
			!store.sessionIds.split(" ").includes(sessionId)
		)
			switchSession(store);
		void follow(store);
		poke(store);
		expectReply(store, message, { recovered: false });
	} catch (error) {
		// A request that never reached the server rejects with a TypeError, whose text is the browser's own.
		const refused = error instanceof Error && !(error instanceof TypeError);
		const { optimistic, unsent } = store.state;
		const index = optimistic.indexOf(outgoing);
		updateRoom(store, {
			...store.state,
			optimistic: index === -1 ? optimistic : optimistic.toSpliced(index, 1),
			unsent: [...unsent, { message, at, reason: refused ? error.message : null }],
		});
	}
}

function expectReply(
	store: RoomStore,
	message: string,
	{ recovered }: { recovered: boolean },
): void {
	replied(store, message);
	const timer = setTimeout(() => {
		store.unanswered.delete(message);
		if (!store.state.optimistic.some((entry) => entry.message === message)) return;
		if (recovered) {
			giveUp(store, message);
			return;
		}
		void recover(store, message);
	}, NO_REPLY_MS);
	store.unanswered.set(message, timer);
}

async function recover(store: RoomStore, message: string): Promise<void> {
	try {
		const response = await api(`/bot/v1/rooms/${encodeURIComponent(store.room)}/recover`, {
			method: "POST",
			body: JSON.stringify({ message }),
		});
		if (response.status === 409) {
			// Not wedged: the message waits for the open turn, which can last as long as a job.
			expectReply(store, message, { recovered: false });
			return;
		}
		if (!response.ok) throw new Error(await errorMessage(response, "The server refused."));
	} catch (error) {
		if (!(error instanceof SignedOutError)) giveUp(store, message);
		return;
	}
	// Same thread, new session: drop the old follower and read the new one from its first event.
	store.controller?.abort();
	store.controller = null;
	store.sessionIds = null;
	const state = streamState(store.state, store.cursor);
	store.cursor = 0;
	updateRoom(store, {
		...state,
		terminal: false,
		items: [
			...state.items,
			{
				kind: "notice",
				key: `recovered:${Date.now()}:${state.items.length}`,
				at: new Date().toISOString(),
				icon: "check",
				label: "Thread restarted",
				detail:
					"It had stopped answering, so it was started fresh and your message sent again. It will not remember this conversation, only what is in Memory.",
			},
		],
	});
	expectReply(store, message, { recovered: true });
	void follow(store);
}

function giveUp(store: RoomStore, message: string): void {
	const { state } = store;
	const index = state.optimistic.findIndex((entry) => entry.message === message);
	if (index < 0) return;
	updateRoom(store, {
		...state,
		...settledFields(),
		optimistic: state.optimistic.toSpliced(index, 1),
		items: [
			...state.items,
			{
				kind: "notice",
				key: `unanswered:${Date.now()}:${state.items.length}`,
				at: new Date().toISOString(),
				icon: "alert",
				label: "No reply",
				detail:
					"The message was accepted, but this thread never picked it up, even after a restart. Check the server logs, or start the thread over.",
				tone: "error",
				action: "start-over",
			},
		],
	});
}

function replied(store: RoomStore, message: string): void {
	const timer = store.unanswered.get(message);
	if (timer !== undefined) clearTimeout(timer);
	store.unanswered.delete(message);
}

export async function answerRequest(
	store: RoomStore,
	requestId: string,
	optionId: string | undefined,
	note: string,
): Promise<boolean> {
	const trimmed = note.trim();
	if (optionId === undefined && trimmed === "") return false;
	updateRoom(store, {
		...store.state,
		answering: new Set(store.state.answering).add(requestId),
	});
	try {
		const response = await api(`/bot/v1/rooms/${encodeURIComponent(store.room)}/respond`, {
			method: "POST",
			body: JSON.stringify({
				responses: [
					{
						requestId,
						...(optionId === undefined ? {} : { optionId }),
						...(trimmed === "" ? {} : { text: trimmed }),
					},
				],
			}),
		});
		if (!response.ok) throw new Error(`answer refused: ${response.status}`);
		void follow(store);
		poke(store);
		return true;
	} catch (error) {
		const answering = new Set(store.state.answering);
		answering.delete(requestId);
		updateRoom(store, { ...store.state, answering });
		if (!(error instanceof SignedOutError))
			pushError(store, "Answer not sent", requestFailure(error));
		return false;
	}
}

export async function cancelTurn(store: RoomStore): Promise<void> {
	try {
		await api(`/bot/v1/rooms/${encodeURIComponent(store.room)}/cancel`, { method: "POST" });
	} catch {
		// The stream still shows whether the turn stopped.
	}
}

export async function startOver(store: RoomStore): Promise<boolean> {
	try {
		const response = await api(`/bot/v1/rooms/${encodeURIComponent(store.room)}/reset`, {
			method: "POST",
		});
		if (!response.ok) throw new Error(`reset refused: ${response.status}`);
	} catch (error) {
		if (error instanceof SignedOutError) return false;
		pushError(store, "Could not start over", requestFailure(error));
		return false;
	}
	restartRoom(store);
	return true;
}

export async function branchRoom(store: RoomStore, eventAt: string): Promise<boolean> {
	try {
		const response = await api(`/bot/v1/rooms/${encodeURIComponent(store.room)}/fork`, {
			method: "POST",
			body: JSON.stringify({ eventAt }),
		});
		if (response.status === 404 || response.status === 409) {
			pushError(
				store,
				"Could not go back to that message",
				await errorMessage(response, "Something went wrong. Try again in a moment."),
			);
			return false;
		}
		if (!response.ok) throw new Error(`fork refused: ${response.status}`);
	} catch (error) {
		if (error instanceof SignedOutError) return false;
		pushError(store, "Could not go back to that message", requestFailure(error));
		return false;
	}
	poke(store);
	return true;
}

function switchSession(store: RoomStore): void {
	store.controller?.abort();
	store.controller = null;
	reset(store);
	store.sessionIds = null;
}

export function restartRoom(store: RoomStore): void {
	switchSession(store);
	store.prewarmed = false;
	store.cursor = 0;
	updateRoom(store, {
		...initialState(),
		loaded: true,
		optimistic: store.state.optimistic,
	});
	void follow(store);
}

function pushError(store: RoomStore, label: string, detail: string): void {
	const { state } = store;
	updateRoom(store, {
		...state,
		items: [
			...state.items,
			{
				kind: "notice",
				key: `error:${Date.now()}:${state.items.length}`,
				at: new Date().toISOString(),
				icon: "alert",
				label,
				tone: "error",
				detail,
			},
		],
	});
}

function settledFields() {
	return { live: false, liveLabel: null, awaitingJob: false, drafts: new Map<string, string>() };
}

function reset(store: RoomStore): void {
	for (const timer of store.unanswered.values()) clearTimeout(timer);
	store.unanswered.clear();
	store.seen.clear();
	store.cursor = null;
}

// A session change must not flash an empty transcript before the replacement stream arrives.
function streamState(state: RoomState, cursor: number | null): RoomState {
	if (cursor !== null) return state;
	return {
		...initialState(),
		loaded: state.loaded,
		optimistic: state.optimistic,
		unsent: state.unsent,
	};
}

function applyEvents(previous: RoomState, events: readonly ThreadEvent[], now: string) {
	const replies: string[] = [];
	let speaking = false;
	let state = {
		...previous,
		items: [...previous.items],
		drafts: new Map(previous.drafts),
		asks: new Map(previous.asks),
		resolutions: new Map(previous.resolutions),
		calls: new Map(previous.calls),
		offers: new Map(previous.offers),
		joinedCalls: [...previous.joinedCalls],
		parts: new Map(previous.parts),
		signIns: new Map(previous.signIns),
		answering: new Set(previous.answering),
		optimistic: [...previous.optimistic],
	};
	for (const event of events) {
		try {
			const at = event.meta?.at ?? now;
			const key = event.key;
			const data = (isRecord(event.data) ? event.data : {}) as Record<string, unknown>;
			switch (event.type) {
				case "delivery.consumed": {
					const message = textOfParts(data.parts as never);
					if (message === "") break;
					const note = teammateNote(message);
					if (note !== null) {
						state.items.push({ kind: "peer", key, at, from: note.from, text: note.text });
						break;
					}
					const notice = systemNotice(message);
					if (notice !== null) {
						if (notice.label === "Due now") state.awaitingJob = true;
						state.items.push({ kind: "notice", key, at, ...notice });
						break;
					}
					state.awaitingJob = false;
					const pending = state.optimistic.findIndex((entry) => entry.message === message);
					const renderKey = state.optimistic[pending]?.renderKey;
					if (pending >= 0) state.optimistic.splice(pending, 1);
					replies.push(message);
					if (endsWithFailedReply(state.items, message)) state.items.splice(-2);
					state.items.push({ kind: "you", key, renderKey, at, text: message });
					break;
				}
				case "content.delta": {
					const part = text(data.partId) ?? "";
					if (typeof data.kind === "string") state.parts.set(part, data.kind);
					if (state.awaitingJob || (state.parts.get(part) ?? "text") !== "text") break;
					speaking = true;
					state.drafts.set(part, (state.drafts.get(part) ?? "") + (text(data.delta) ?? ""));
					break;
				}
				case "content.completed": {
					const part = text(data.partId) ?? "";
					state.drafts.delete(part);
					state.parts.delete(part);
					const said = data.kind === "text" ? textOfValue(data.value) : "";
					const remark = state.awaitingJob && data.phase === "narration";
					if (said.trim() !== "" && !remark) state.items.push({ kind: "bot", key, at, text: said });
					break;
				}
				case "call.requested": {
					const capability = isRecord(data.capability) ? data.capability : {};
					const name = text(capability.name) ?? "a tool";
					const callId = text(data.callId);
					if (callId !== undefined) state.calls.set(callId, { name, input: data.input });
					if (name.split("__").pop() === "run_job") state.awaitingJob = true;
					// The model managing its own background work is not something to show.
					if (capability.kind === "control") break;
					state.liveLabel =
						text(capability.label) ??
						(capability.kind === "agent" ? `Asking ${name}` : humanTool(name));
					break;
				}
				case "call.progress": {
					const callId = text(data.callId) ?? "";
					if (!isHire(state.calls.get(callId))) break;
					const shown = state.offers.get(callId);
					if (shown === undefined) state.items.push({ kind: "offer", key: callId, at, callId });
					state.offers.set(callId, {
						...(data.output as Offer),
						requestId: shown?.requestId ?? null,
						unticked: shown?.unticked ?? new Set(),
						outcome: "open",
					});
					break;
				}
				case "call.settled": {
					const callId = text(data.callId) ?? "";
					const call = state.calls.get(callId);
					if (call === undefined) break;
					const output = data.output;
					const offer = state.offers.get(callId);
					if (offer !== undefined) {
						const joined = offer.bots.some((bot) => bot.hire.state === "done");
						const declined = isRecord(output) && output.declined !== undefined;
						let outcome: OfferCard["outcome"] = "replaced";
						if (joined) outcome = "joined";
						else if (declined) outcome = "declined";
						state.offers.set(callId, { ...offer, outcome });
						if (joined) state.joinedCalls.push(callId);
						break;
					}
					if (call.name.split("__").pop() === "run_job") {
						// A job's run comes back as its call's result, after its task finishes the work.
						state.awaitingJob = false;
						state.liveLabel = null;
						const result = isRecord(output) ? output : {};
						const job = text(result.jobId);
						if (data.outcome === "failed") {
							state.items.push({
								kind: "notice",
								key,
								at,
								icon: "alert",
								tone: "error",
								label: "Work failed",
								...(job === undefined ? {} : { jobId: job }),
							});
						} else if (
							data.outcome === "completed" &&
							result.ran === true &&
							result.status !== "failed" &&
							result.status !== "superseded"
						) {
							const stopped = result.status === "cancelled";
							state.items.push({
								kind: "notice",
								key,
								at,
								icon: stopped ? "x" : "check",
								label: stopped ? "Work cancelled" : "Work came back",
								...(job === undefined ? {} : { jobId: job }),
							});
						}
						break;
					}
					if (data.outcome !== "completed") break;
					const notice = actionNotice(call.name, output);
					if (notice !== null) state.items.push({ kind: "notice", key, at, ...notice });
					break;
				}
				case "interaction.opened": {
					const request = isRecord(data.request) ? data.request : {};
					const interactionId = text(data.interactionId) ?? key;
					if (request.kind === "sign-in") {
						const signIn = isRecord(request.signIn) ? request.signIn : {};
						const name = text(signIn.displayName) ?? text(signIn.name) ?? "a connector";
						state.signIns.set(interactionId, name);
						state.items.push({
							kind: "notice",
							key,
							at,
							icon: "plug",
							label: `Sign in to ${name} to continue`,
							detail: "The Bot needs an account it can use. Connect it and the work carries on.",
							action: "open-connectors",
						});
						break;
					}
					if (state.asks.has(interactionId)) break;
					state.asks.set(interactionId, askOf(data as never, state.calls));
					const callId = isRecord(data.subject) ? text(data.subject.callId) : undefined;
					const offer = state.offers.get(callId ?? "");
					if (callId !== undefined && offer !== undefined) {
						state.offers.set(callId, { ...offer, requestId: interactionId });
						break;
					}
					state.items.push({ kind: "ask", key: interactionId, at, requestId: interactionId });
					break;
				}
				case "interaction.settled": {
					const interactionId = text(data.interactionId) ?? "";
					const signIn = state.signIns.get(interactionId);
					if (signIn !== undefined) {
						state.signIns.delete(interactionId);
						const ok = data.outcome === "accepted";
						state.items.push({
							kind: "notice",
							key,
							at,
							icon: ok ? "check" : "alert",
							label: ok ? `Signed in to ${signIn}` : `Could not sign in to ${signIn}`,
							...(ok ? {} : { tone: "error" as const }),
						});
						break;
					}
					const resolution = resolutionOf(state.asks.get(interactionId), data as never);
					const lastSaid = state.items.findLast((item) => item.kind === "you");
					state.resolutions.set(interactionId, {
						...resolution,
						inThread: lastSaid?.kind === "you" && lastSaid.text === resolution.response?.text,
					});
					state.answering.delete(interactionId);
					break;
				}
				case "turn.started":
					// An earlier session read back before this one may have ended; this one is going.
					state.terminal = false;
					state.live = true;
					state.liveLabel = null;
					break;
				case "turn.paused":
					state = { ...state, ...settledFields() };
					break;
				case "turn.settled": {
					for (const callId of state.joinedCalls)
						state.items.push({ kind: "joined", key: `joined:${callId}`, at, callId });
					state.joinedCalls = [];
					if (data.outcome === "failed") {
						const error = isRecord(data.error) ? data.error : {};
						const notice = failureNotice(text(error.message) ?? "The turn failed.");
						const last = state.items.at(-1);
						// Only when the message got nothing but the error: sending it again after more could start the same job twice.
						const canResend = notice.action === "try-again" || notice.action === "try-later";
						const resend = canResend && last?.kind === "you" ? last.text : undefined;
						state.items.push({
							kind: "notice",
							key,
							at,
							icon: "alert",
							...notice,
							resend,
						});
					}
					state = { ...state, ...settledFields() };
					break;
				}
				case "thread.cut-off": {
					// Nobody is left to take an answer.
					for (const [requestId, { kind }] of state.asks)
						if (!state.resolutions.has(requestId))
							state.resolutions.set(requestId, { requestId, kind, outcome: "ignored" });
					for (const [callId, offer] of state.offers)
						if (offer.outcome === "open")
							state.offers.set(callId, { ...offer, outcome: "replaced" });
					state.answering.clear();
					state.items.push({
						kind: "notice",
						key,
						at,
						icon: "alert",
						label: "Stopped by a restart",
						detail: "Send a message to carry on.",
					});
					state = { ...state, ...settledFields() };
					break;
				}
				case "session.ended": {
					if (data.outcome === "failed") {
						const error = isRecord(data.error) ? data.error : {};
						state.items.push({
							kind: "notice",
							key,
							at,
							icon: "alert",
							...failureNotice(text(error.message) ?? "The conversation failed."),
						});
					}
					for (const [callId, offer] of state.offers)
						if (offer.outcome === "open")
							state.offers.set(callId, { ...offer, outcome: "replaced" });
					state.terminal = true;
					state = { ...state, ...settledFields() };
					break;
				}
				default:
					break;
			}
		} catch {
			// One malformed event must not discard the rest of the chunk.
		}
	}
	return { state, replies, speaking };
}
function nap(store: RoomStore, ms: number): Promise<void> {
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			if (store.wake === done) store.wake = null;
			resolve();
		};
		const timer = setTimeout(done, ms);
		store.wake = done;
	});
}

function poke(store: RoomStore): void {
	store.idle = 0;
	store.wake?.();
}

async function follow(store: RoomStore): Promise<void> {
	if (store.controller !== null || (store.cursor !== null && store.state.terminal)) return;

	const controller = new AbortController();
	store.controller = controller;
	store.idle = 0;
	let waitingForSession = 0;

	try {
		while (!controller.signal.aborted) {
			let response: Response;
			try {
				response = await fetch(
					`/bot/v1/rooms/${encodeURIComponent(store.room)}/stream?startIndex=${store.cursor ?? 0}`,
					{ credentials: "same-origin", signal: controller.signal, headers: workspaceHeaders() },
				);
			} catch {
				if (controller.signal.aborted) break;
				await nap(store, 2_000);
				continue;
			}

			if (controller.signal.aborted) break;
			if (response.status === 401) {
				redirectToWelcome();
				break;
			}
			if (response.status === 503) {
				redirectToLogin();
				break;
			}
			if (response.status === 204) {
				const loaded = { ...streamState(store.state, store.cursor), loaded: true };
				store.cursor ??= 0;
				updateRoom(store, loaded);
				if (loaded.optimistic.length > 0 && waitingForSession++ < 30) {
					await nap(store, 700);
					continue;
				}
				if (loaded.optimistic.length > 0) {
					updateRoom(store, { ...loaded, optimistic: [] });
					pushError(store, "No reply", "Send your message again.");
				}
				waitingForSession = 0;
				await nap(store, 3_000);
				continue;
			}
			if (!response.ok || response.body === null) {
				await nap(store, 3_000);
				continue;
			}

			const sessionIds = response.headers.get("x-bot-session");
			if (sessionIds !== null && store.sessionIds !== null && sessionIds !== store.sessionIds) {
				// The thread's sessions changed; the old cursor means nothing there.
				void response.body.cancel();
				reset(store);
				store.sessionIds = sessionIds;
				continue;
			}
			store.sessionIds = sessionIds;

			const received = await read(store, response.body, controller.signal);
			if (controller.signal.aborted) break;
			if (received === 0 || !store.state.loaded) {
				const loaded = { ...streamState(store.state, store.cursor), loaded: true };
				store.cursor ??= 0;
				updateRoom(store, loaded);
			}
			if (store.state.terminal) break;
			store.idle = received > 0 ? 0 : Math.min(store.idle + 1, 6);
			await nap(store, 600 * 2 ** store.idle);
		}
	} finally {
		// A follower that was replaced (see `restartRoom`) leaves the new one's state alone.
		if (store.controller === controller) {
			store.controller = null;
		}
		// Someone came back while this reader was unwinding from an abort.
		if (controller.signal.aborted && store.listeners.size > 0) void follow(store);
	}
}

async function read(
	store: RoomStore,
	body: ReadableStream<Uint8Array>,
	signal: AbortSignal,
): Promise<number> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	let received = 0;
	let caughtUp = false;
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done || signal.aborted) break;
			buffer += decoder.decode(value, { stream: true });
			const before = received;
			let nextCursor = store.cursor ?? 0;
			const events: ThreadEvent[] = [];
			let newline = buffer.indexOf("\n");
			while (newline >= 0) {
				const line = buffer.slice(0, newline);
				buffer = buffer.slice(newline + 1);
				newline = buffer.indexOf("\n");
				if (line.trim() === "") continue;
				try {
					const event = JSON.parse(line) as ThreadEvent;
					if (event.type === CAUGHT_UP) {
						caughtUp = true;
						continue;
					}
					received += 1;
					// The cursor moves once a stored line has arrived whole (see `inThread`).
					if (typeof event.cursor === "number") nextCursor = Math.max(nextCursor, event.cursor);
					if (!store.seen.has(event.key)) {
						store.seen.add(event.key);
						events.push(event);
					}
				} catch {
					// One malformed line should not end the thread.
				}
			}
			const loaded = store.state.loaded || caughtUp;
			if (received === before && loaded === store.state.loaded) continue;
			const previous = { ...streamState(store.state, store.cursor), loaded };
			store.cursor = nextCursor;
			if (events.length === 0) {
				updateRoom(store, previous);
				continue;
			}
			const { state, replies, speaking } = applyEvents(previous, events, new Date().toISOString());
			for (const message of replies) replied(store, message);
			if (speaking) spoke(store.room);
			updateRoom(store, state);
		}
	} catch {
		// Dropped connection; the caller reconnects from the cursor.
	}
	return received;
}

/** Bots whose hire line says the QA suite made them as a fixture. */
export function qaFixtureBots(activity: readonly ActivityEvent[]): ReadonlySet<string> {
	const ids = new Set<string>();
	for (const event of activity) {
		if (event.kind === "bot.hired" && event.botId != null && / as QA fixture\.?$/.test(event.text))
			ids.add(event.botId);
	}
	return ids;
}

/**
 * The transcript: the room's own events, interleaved with the feed. In a Bot's
 * thread, a job is one block, from when it was given until it is finished.
 */
export function buildTimeline(
	member: Member,
	items: readonly RoomItem[],
	activity: readonly ActivityEvent[],
	members: readonly Member[] = [],
): TimelineItem[] {
	type Entry =
		| { readonly at: string; readonly item: TimelineItem }
		| { readonly at: string; readonly event: ActivityEvent };
	const entries: Entry[] = items.map((item) => ({ at: item.at, item }));
	// Each thread shows its own work. A job remembers the thread it was asked in
	// (`data.room`, on events recorded since that was added); older events carry
	// none and keep their old place.
	const roomOf = new Map<string, string>();
	for (const event of activity) {
		const room = event.data?.room;
		if (event.jobId != null && typeof room === "string") roomOf.set(event.jobId, room);
	}
	const nameOfRoom = (room: string) =>
		room === HQ_ROOM_NAME
			? "HQ"
			: (members.find((entry) => entry.room === room)?.name ?? "A teammate");
	// HQ relays a finished job itself when its session wakes for it. When that
	// wake never comes, the feed still knows the job closed; a notice here keeps
	// the result in front of the person either way, skipped when the relay came.
	const relayedJobs = new Set(
		items.flatMap((item) =>
			item.kind === "notice" && item.label === "Work came back" && item.jobId !== undefined
				? [item.jobId]
				: [],
		),
	);
	const relayed = items
		.filter((item) => item.kind === "notice" && item.label === "Work came back")
		.map((item) => Date.parse(item.at));
	const relayedNear = (at: string) =>
		relayed.some((when) => Math.abs(when - Date.parse(at)) < 3 * 60_000);
	const wasRelayed = (event: ActivityEvent) =>
		event.kind === "job.done" &&
		((event.jobId != null && relayedJobs.has(event.jobId)) || relayedNear(event.at));
	const jobItem = (event: ActivityEvent): JobItem => {
		const data = event.data ?? {};
		const failed = event.kind === "job.failed";
		const said = failed ? data.error : data.summary;
		return {
			kind: "job",
			key: event.id,
			at: event.at,
			jobId: event.jobId ?? null,
			botId: event.botId ?? null,
			title: text(data.title) ?? /"([^"]+)"/.exec(event.text)?.[1] ?? "A job",
			failed,
			text: text(said) ?? event.text.slice(event.text.indexOf(": ") + 2),
			retried: activity.some(
				(later) =>
					later.jobId != null &&
					later.jobId === event.jobId &&
					later.at > event.at &&
					["job.assigned", "job.started", "job.rewound"].includes(later.kind),
			),
		};
	};
	// Bots the QA suite hired to test the roster (role "QA fixture") come and go
	// within a minute; their arrival and removal are not news for a person.
	const fixtures = qaFixtureBots(activity);
	for (const event of activity) {
		if (event.botId != null && fixtures.has(event.botId)) continue;
		// A failed turn shows in its own thread, from that thread's stream (see agent/hooks/audit.ts).
		// Recorded before it was marked, it is known by its wording.
		if (event.data?.turn === true || /^A turn failed \(/.test(event.text)) continue;
		// A thread that was started over shows nothing from before that moment.
		if (member.clearedAt !== null && event.at < member.clearedAt) continue;
		const jobRoom = event.jobId == null ? undefined : roomOf.get(event.jobId);
		const close = event.kind === "job.done" || event.kind === "job.failed";
		const relevant =
			member.kind === "bot"
				? event.botId === member.id && event.kind.startsWith("job.")
				: event.kind === "bot.hired" ||
					event.kind === "bot.retired" ||
					event.kind === "computer.takeover" ||
					(event.kind === "memory.saved" && event.botId === null) ||
					// Only work asked here, and only when HQ's own relay never came.
					(close && (jobRoom === undefined ? true : jobRoom === member.room) && !wasRelayed(event));
		if (relevant) entries.push({ at: event.at, event });
	}
	entries.sort((left, right) => left.at.localeCompare(right.at));

	const out: TimelineItem[] = [];
	const introduced = new Set<string>();
	for (const entry of entries) {
		if ("item" in entry) {
			out.push(entry.item);
			continue;
		}
		const { event } = entry;
		if (member.kind === "hq") {
			if (event.kind === "job.done" || event.kind === "job.failed") {
				out.push(jobItem(event));
				continue;
			}
			if (event.kind === "memory.saved") {
				out.push({
					kind: "notice",
					key: event.id,
					at: event.at,
					icon: "dot",
					label: "Memory",
					detail: event.text,
					quiet: true,
				});
				continue;
			}
			out.push({
				kind: "notice",
				key: event.id,
				at: event.at,
				icon: event.kind === "computer.takeover" ? "monitor" : "person",
				label: withoutEmoji(event.text)
					.replace(/joined the team as .*/s, "joined the team")
					.replace(/\.( \d+ open job.*)?$/s, ""),
			});
			continue;
		}
		// Work this Bot was given from another thread reads as a conversation: who
		// asked, then the answer. The live step is on the working row meanwhile.
		const jobRoom = event.jobId == null ? undefined : roomOf.get(event.jobId);
		if (jobRoom !== undefined && jobRoom !== member.room && event.jobId != null) {
			// Who asked, once per job, from whichever of its events comes first.
			if (!introduced.has(event.jobId)) {
				introduced.add(event.jobId);
				const title =
					typeof event.data?.title === "string"
						? event.data.title
						: /"([^"]+)"/.exec(event.text)?.[1];
				if (title !== undefined)
					out.push({
						kind: "peer",
						key: `asked:${event.jobId}`,
						at: event.at,
						from: nameOfRoom(jobRoom),
						text: title,
					});
			}
			if (event.kind === "job.done") {
				// The result itself when the job kept one, else its one-line summary.
				const deliverable =
					typeof event.data?.deliverable === "string" && event.data.deliverable.trim() !== ""
						? event.data.deliverable
						: null;
				const summary =
					typeof event.data?.summary === "string"
						? event.data.summary
						: event.text.slice(event.text.indexOf(": ") + 2);
				out.push({
					kind: "bot",
					key: event.id,
					at: event.at,
					text: deliverable ?? summary,
					fromJob: true,
				});
			} else if (event.kind === "job.failed") {
				out.push(jobItem(event));
			}
			continue;
		}
		const index =
			event.jobId == null
				? out.length - 1
				: out.findLastIndex((item) => item.kind === "steps" && item.jobId === event.jobId);
		const block = out[index];
		const finished =
			block?.kind === "steps" &&
			["job.done", "job.cancelled"].includes(block.events.at(-1)?.kind ?? "");
		if (block?.kind === "steps" && block.jobId === event.jobId && !finished) {
			out[index] = { ...block, events: [...block.events, event] };
		} else {
			out.push({
				kind: "steps",
				key: `steps:${event.id}`,
				at: event.at,
				jobId: event.jobId,
				events: [event],
			});
		}
	}
	const lastSaid = out.findLastIndex((item) => item.kind === "you");
	const rowJobs = new Set(out.flatMap((item) => (item.kind === "steps" ? [item.jobId] : [])));
	const current = out.filter((item, index) => {
		if (item.kind !== "notice") return true;
		if (item.jobId !== undefined && rowJobs.has(item.jobId)) return false;
		return index > lastSaid || item.tone !== "error";
	});
	return withBranches(current, member.branches ?? []);
}

/**
 * Marks what a thread said after a message it later went back to, and puts a
 * divider where the new branch starts: how much stayed behind, and the jobs
 * started back there that are still going, so nothing continues unseen.
 */
export function withBranches(
	items: readonly TimelineItem[],
	branches: readonly Member["branches"][number][],
): TimelineItem[] {
	let out = [...items];
	for (const branch of branches) {
		const point = out.findLastIndex(
			(item) => (item.kind === "you" || item.kind === "bot") && item.at === branch.eventAt,
		);
		if (point < 0) continue;
		let last = point;
		let left = 0;
		for (let index = point + 1; index < out.length; index++) {
			const item = out[index];
			if (item === undefined || item.at > branch.at) break;
			out[index] = { ...item, old: true };
			last = index;
			if (item.kind === "you" || item.kind === "bot" || item.kind === "peer") left++;
		}
		const open = branch.jobs.filter((job) => !["done", "failed", "cancelled"].includes(job.status));
		const said = out[point];
		const words =
			said !== undefined && "text" in said
				? said.text
						.replace(/[*_`#>]/g, "")
						.replace(/\s+/g, " ")
						.trim()
						.replace(/^(?:[-•]|\d+[.)])\s+/, "")
				: "";
		const quote =
			words === ""
				? null
				: `\u201c${words.length > 60 ? `${words.slice(0, 58).replace(/\s+\S*$/, "")}\u2026` : words}\u201d`;
		const divider: TimelineItem = {
			kind: "notice",
			key: `branch:${branch.at}`,
			at: branch.at,
			icon: "branch",
			label: quote === null ? "Went back to an earlier message" : `Went back to ${quote}`,
			...(left > 0 || open.length > 0
				? {
						detail: [
							left > 0
								? `${left} ${left === 1 ? "message" : "messages"} above stay on the old branch`
								: null,
							open.length > 0
								? `still going from it: ${open.map((job) => job.title).join(", ")}`
								: null,
						]
							.filter((part) => part !== null)
							.join(" · "),
					}
				: {}),
		};
		out = [...out.slice(0, last + 1), divider, ...out.slice(last + 1)];
	}
	return out;
}
