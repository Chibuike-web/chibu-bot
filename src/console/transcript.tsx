"use client";

import type { InputRequest, InputResolution } from "./asks";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import {
	CheckIcon,
	ChevronDownIcon,
	CircleAlertIcon,
	CircleCheckIcon,
	CircleXIcon,
	ClockIcon,
	CopyIcon,
	DotIcon,
	FilePenIcon,
	FolderIcon,
	GitBranchIcon,
	GlobeIcon,
	HandIcon,
	HistoryIcon,
	type LucideIcon,
	MailIcon,
	MessageCircleQuestionIcon,
	MonitorIcon,
	PaperclipIcon,
	PlugIcon,
	RotateCcwIcon,
	TriangleAlertIcon,
	UserIcon,
	XIcon,
} from "lucide-react";

import { catalogEntry } from "../../agent/lib/catalog";
import { jobFailure } from "../../agent/lib/job-failure";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from "@/components/ui/trace";

import { AppConnectionCard } from "./app-connection-card";
import { AskCard } from "./ask-card";
import { Avatar } from "./avatar";
import { clock, dividerWhen, needsDivider } from "./format";
import { api, errorMessage } from "./api";
import type { Busy } from "./chat";
import { LiveAvatar } from "./live-avatar";
import { MentionText, useTeam } from "./mentions";
import { DeclinedOffer, JoinedCard, OfferCard } from "./offer-card";
import { Prose } from "./prose";
import {
	sendMessage,
	resendMessage,
	answerRequest,
	branchRoom,
	tickOffer,
	startOver,
	retryReply,
	type JobItem,
	type Notice,
	type NoticeIcon,
	type RoomState,
	type RoomStore,
	type StepsItem,
	type TimelineItem,
} from "./room-store";
import { MessagesSkeleton } from "./skeletons";
import { suggestionsFor } from "./suggestions";
import type { ActivityEvent, Member } from "./types";

const STEP_WORDS: Readonly<Record<string, string>> = {
	"job.assigned": "Assigned",
	"job.started": "Started",
	"job.progress": "Did",
	"job.artifact": "Saved",
	"job.blocked": "Waiting",
	"job.done": "Finished",
	"job.failed": "Failed",
	"job.cancelled": "Cancelled",
	"job.crashed": "Crashed",
	"job.stranded": "Restarted",
	"job.moved": "Moved",
	"job.rewound": "Rewound",
	"job.learned": "Learned",
};

/** Each notice's glyph, in lucide. */
const NOTICE_ICONS: Readonly<Record<NoticeIcon, LucideIcon>> = {
	alert: CircleAlertIcon,
	branch: GitBranchIcon,
	check: CircleCheckIcon,
	clock: ClockIcon,
	dot: DotIcon,
	folder: FolderIcon,
	mail: MailIcon,
	monitor: MonitorIcon,
	person: UserIcon,
	plug: PlugIcon,
	x: XIcon,
};

/** What was said after a message the thread later went back to: readable, set back. */
const OLD = "opacity-45 saturate-50";

/** A chat bubble; who it belongs to adds its side and colour. */
const BUBBLE =
	"msg my-1.5 w-fit rounded-[20px] px-3.5 py-2 text-sm leading-6 text-pretty wrap-anywhere";
/** Your side of a thread wears the colour of the one you are talking to. */
const YOURS =
	"max-w-[80vw] bg-(--thread-color) text-white whitespace-pre-wrap sm:max-w-[min(75vw,540px)] [&_a]:text-white";
/** A rich reply (a table or code) may take the whole column. */
const THEIRS =
	"max-w-[86vw] bg-bubble sm:max-w-[min(80vw,612px)] has-[table]:sm:max-w-full has-[pre]:sm:max-w-full";
const PEERS = "max-w-[86vw] border border-border sm:max-w-[min(80vw,612px)]";

const EVENT_CARD = "my-2 w-full max-w-[440px] flex-row gap-3 self-start px-3.5";

/** How close to the bottom still counts as following the conversation. */
const PINNED_PX = 90;

/**
 * The answer the server recorded for a request whose resolution never reaches
 * the room's stream, as requests raised inside background work do.
 */
function answeredResolution(member: Member, request: InputRequest): InputResolution | undefined {
	const answered = member.answered[request.requestId];
	if (answered === undefined) return undefined;
	return {
		kind: request.kind,
		requestId: request.requestId,
		outcome: answered.outcome,
		...(answered.optionId === null
			? {}
			: { response: { requestId: request.requestId, optionId: answered.optionId } }),
	} as InputResolution;
}

export function Transcript({
	member,
	room,
	timeline,
	activity,
	busy,
	user,
	store,
	onOpenComputer,
	onSelect,
	className,
}: {
	member: Member;
	room: RoomState;
	timeline: readonly TimelineItem[];
	activity: readonly ActivityEvent[];
	/** Teammates on work for this thread; see `busyIn` in chat.tsx. */
	busy: readonly Busy[];
	user: string;
	store: RoomStore;
	onOpenComputer: (requestId: string) => void;
	onSelect: (id: string) => void;
	className?: string;
}) {
	const scroller = useRef<HTMLDivElement>(null);
	const team = useTeam();
	const faceFor = (face: string | undefined) =>
		face === undefined
			? undefined
			: team.find((entry) => entry.id === face || entry.name.toLowerCase() === face.toLowerCase());
	const pinned = useRef(true);
	const [openSteps, setOpenSteps] = useState<ReadonlySet<string>>(() => new Set());
	const [notes, setNotes] = useState<ReadonlyMap<string, string>>(() => new Map());
	const [showMore, setShowMore] = useState(false);
	// What was already in the thread when it opened appears with it, at once; only
	// what arrives afterwards eases in. Each row's element is marked the first
	// time it is seen, so an element already on screen never animates again
	// (marking the whole thread instead replayed every row's entrance).
	const seen = useRef(new WeakSet<Element>());
	const armedAt = useRef<number | null>(null);
	useLayoutEffect(() => {
		const list = scroller.current?.querySelector(".transcript");
		if (list === null || list === undefined) return;
		// The history a thread opens with lands in a burst; it is not news.
		if (armedAt.current === null && room.loaded) armedAt.current = performance.now() + 300;
		const armed = armedAt.current !== null && performance.now() > armedAt.current;
		for (const row of Array.from(list.children)) {
			if (seen.current.has(row)) continue;
			seen.current.add(row);
			if (armed) (row as HTMLElement).dataset.arrived = "";
		}
	});

	// Keep the latest message in view, unless the reader scrolled up to look back.
	useLayoutEffect(() => {
		const element = scroller.current;
		if (element !== null && pinned.current) element.scrollTop = element.scrollHeight;
	});

	const toggleSteps = (key: string) =>
		setOpenSteps((current) => {
			const next = new Set(current);
			if (!next.delete(key)) next.add(key);
			return next;
		});

	const answer = async (requestId: string, optionId: string | undefined) => {
		const sent = await answerRequest(store, requestId, optionId, notes.get(requestId) ?? "");
		if (!sent) return;
		setNotes((current) => {
			const next = new Map(current);
			next.delete(requestId);
			return next;
		});
	};

	let body: ReactNode;
	const outgoing = room.optimistic.length + room.unsent.length;
	if (!room.loaded) {
		body = <MessagesSkeleton />;
	} else if (timeline.length === 0 && outgoing === 0) {
		body = (
			<EmptyChat
				member={member}
				showMore={showMore}
				onMore={() => setShowMore(true)}
				onSuggest={(text) => void sendMessage(store, text)}
			/>
		);
	} else {
		const rows: ReactNode[] = [];
		let lastAt: string | null = null;
		// Changing the divider key on confirmation would replay its entrance animation.
		let dividers = 0;
		const addDivider = (at: string, visibility: "visible" | "invisible" = "visible") => {
			if (needsDivider(lastAt, at)) {
				rows.push(
					<div
						key={`divider:${dividers}`}
						className={cn("mt-3.5 mb-2.5 text-center text-sm text-faint tabular-nums", visibility)}
					>
						{dividerWhen(at)}
					</div>,
				);
				dividers += 1;
			}
			lastAt = at;
		};

		for (const item of timeline) {
			addDivider(item.at);

			switch (item.kind) {
				case "you":
					rows.push(
						<SentBubble key={item.renderKey ?? item.key} text={item.text} old={item.old} />,
					);
					break;
				case "bot":
					rows.push(
						<div
							key={item.key}
							className={cn(
								"group/msg flex max-w-full origin-bottom-left items-center gap-1 self-start",
								item.old && OLD,
							)}
						>
							<div className={cn(BUBBLE, THEIRS)}>
								<Prose text={item.text} />
							</div>
							{!item.fromJob && (
								<BranchButton eventAt={item.at} store={store} disabled={room.live} />
							)}
						</div>,
					);
					break;
				case "peer": {
					const sender = team.find((entry) => entry.name.toLowerCase() === item.from.toLowerCase());
					rows.push(
						<div
							key={item.key}
							className={cn(
								"flex max-w-full origin-bottom-left items-end gap-1.5 self-start",
								item.old && OLD,
							)}
						>
							{sender ? <Avatar member={sender} size={24} /> : null}
							<div className={cn(BUBBLE, PEERS)}>
								<span className="mb-0.5 block text-sm font-medium text-muted-foreground">
									{item.from}
								</span>
								<Prose text={item.text} />
							</div>
						</div>,
					);
					break;
				}
				case "notice": {
					const face = faceFor(item.face);
					const Glyph = NOTICE_ICONS[item.icon];
					const error = item.tone === "error";
					// What was remembered is a quiet line under the exchange; the Memory page has the rest.
					if (item.quiet === true) {
						rows.push(
							<div
								key={item.key}
								className={cn(
									"-mt-1 mb-1 self-center text-center text-sm text-faint",
									item.old && OLD,
								)}
							>
								{item.detail ?? item.label}
							</div>,
						);
						break;
					}
					if (item.action === "try-again") {
						rows.push(
							<AnimatedCollapse key={item.key}>
								<ConnectionCard notice={item} name={member.name} old={item.old} store={store} />
							</AnimatedCollapse>,
						);
						break;
					}
					if (error || item.action !== undefined) {
						const { resend } = item;
						rows.push(
							<AnimatedCollapse key={item.key}>
								<Card size="sm" className={cn(EVENT_CARD, item.old && OLD)}>
									<Glyph
										className={cn(
											"mt-0.5 size-4 flex-none",
											error ? "text-destructive" : "text-muted-foreground",
										)}
									/>
									<div className="min-w-0 flex-1">
										<p className="m-0 font-medium">{item.label}</p>
										{item.detail ? (
											<p className="m-0 mt-0.5 text-muted-foreground wrap-anywhere">
												{item.detail}
											</p>
										) : null}
										{item.action === "start-over" ? (
											<Button
												variant="secondary"
												size="sm"
												className="mt-2.5"
												onClick={() => void startOver(store)}
											>
												Start over
											</Button>
										) : null}
										{item.action === "open-connectors" ? (
											<Button
												size="sm"
												className="mt-2.5"
												onClick={() => window.location.assign("#connectors")}
											>
												Open connectors
											</Button>
										) : null}
										{item.action === "open-models" ? (
											<Button
												variant="secondary"
												size="sm"
												className="mt-2.5"
												onClick={() => window.location.assign("#models")}
											>
												Choose a model
											</Button>
										) : null}
										{resend === undefined ? null : (
											<Button
												variant="secondary"
												size="sm"
												className="mt-2.5"
												onClick={() => void retryReply(store, resend)}
											>
												Try again
											</Button>
										)}
									</div>
								</Card>
							</AnimatedCollapse>,
						);
						break;
					}
					rows.push(
						<div
							key={item.key}
							className={cn(
								"my-2 flex max-w-full items-center gap-1.5 self-center text-sm text-faint",
								item.old && OLD,
							)}
						>
							{face === undefined ? (
								<Glyph className="size-3.5 flex-none" />
							) : (
								<Avatar member={face} size={16} />
							)}
							<span className="min-w-0 wrap-anywhere">
								{item.label}
								{item.detail ? (
									<b className="ml-1.5 font-medium text-muted-foreground">{item.detail}</b>
								) : null}
							</span>
						</div>,
					);
					break;
				}
				case "job":
					rows.push(
						<JobCard
							key={item.key}
							item={item}
							bot={faceFor(item.botId ?? undefined)}
							{...(member.kind === "hq" ? { onSelect } : {})}
						/>,
					);
					break;
				case "ask": {
					const request = room.asks.get(item.requestId);
					if (request === undefined) break;
					const resolution =
						room.resolutions.get(item.requestId) ?? answeredResolution(member, request);
					const app =
						request.action?.toolName === "connect_app"
							? catalogEntry(String(request.action.input?.app))
							: undefined;
					if (app !== undefined) {
						rows.push(
							<AppConnectionCard
								key={item.key}
								app={app}
								prompt={request.prompt}
								requestId={item.requestId}
								resolution={resolution}
								answering={room.answering.has(item.requestId)}
								old={item.old === true}
								store={store}
							/>,
						);
						break;
					}
					const callId = request.action?.callId;
					const email = activity.find(
						(event) => event.data?.email !== undefined && event.data.callId === callId,
					);
					rows.push(
						<AskCard
							key={item.key}
							request={request}
							resolution={resolution}
							emailState={email === undefined ? undefined : String(email.data?.email)}
							answering={room.answering.has(item.requestId)}
							note={notes.get(item.requestId) ?? ""}
							user={user}
							onNote={(value) => setNotes((current) => new Map(current).set(item.requestId, value))}
							onAnswer={(optionId) => void answer(item.requestId, optionId)}
							onOpenComputer={() => onOpenComputer(item.requestId)}
						/>,
					);
					break;
				}
				case "offer": {
					const offer = room.offers.get(item.callId);
					if (offer === undefined) break;
					const { requestId } = offer;
					rows.push(
						<div
							key={`${item.key}:message`}
							className={cn(BUBBLE, THEIRS, "self-start", item.old && OLD)}
						>
							<Prose text={offer.message} />
						</div>,
					);
					if (offer.outcome === "declined")
						rows.push(<DeclinedOffer key={item.key} offer={offer} />);
					if (offer.outcome === "open" && !item.old)
						rows.push(
							<OfferCard
								key={item.key}
								offer={offer}
								request={requestId === null ? undefined : room.asks.get(requestId)}
								answering={
									requestId !== null &&
									(room.answering.has(requestId) || room.resolutions.has(requestId))
								}
								onTick={(botId, checked) => tickOffer(store, item.callId, botId, checked)}
								onAnswer={(optionId, botIds) => {
									if (requestId !== null)
										void answerRequest(store, requestId, optionId, botIds.join(" "));
								}}
							/>,
						);
					break;
				}
				case "joined": {
					const offer = room.offers.get(item.callId);
					if (offer !== undefined)
						rows.push(<JoinedCard key={item.key} offer={offer} onSelect={onSelect} />);
					break;
				}
				case "steps":
					rows.push(
						<StepsBlock
							key={item.key}
							block={item}
							member={member}
							open={openSteps.has(item.key)}
							onToggle={() => toggleSteps(item.key)}
						/>,
					);
					break;
			}
		}

		const drafts = [...room.drafts.values()].filter((draft) => draft.trim() !== "");
		drafts.forEach((draft, index) => {
			rows.push(
				<div key={`draft:${index}`} className={cn(BUBBLE, THEIRS, "self-start")}>
					<Prose text={draft} />
				</div>,
			);
		});
		room.optimistic.forEach((sending) => {
			addDivider(sending.at, "invisible");
			rows.push(<SentBubble key={sending.renderKey} text={sending.message} pending />);
		});
		room.unsent.forEach((unsent, index) => {
			addDivider(unsent.at, "invisible");
			rows.push(
				<div key={`unsent:${index}`} className="flex flex-col items-end self-end">
					<div className={cn(BUBBLE, YOURS)}>{unsent.message}</div>
					<AnimatedCollapse>
						<div className="mb-1 flex items-center gap-1.5 text-sm text-destructive" role="alert">
							<CircleAlertIcon className="size-3.5 flex-none" />
							<span>{unsent.reason === null ? "Not sent" : `Not sent: ${unsent.reason}`}</span>
							<Button
								variant="link"
								size="sm"
								className="text-inherit underline"
								onClick={() => void resendMessage(store, unsent)}
							>
								Try again
							</Button>
						</div>
					</AnimatedCollapse>
				</div>,
			);
		});
		const last = timeline.at(-1);
		const jobShowsWork =
			last?.kind === "steps" &&
			!["job.done", "job.failed", "job.cancelled"].includes(last.events.at(-1)?.kind ?? "") &&
			outgoing === 0 &&
			member.jobs.some((job) => job.id === last.jobId && job.status !== "blocked");
		if (room.live && drafts.length === 0 && !jobShowsWork) {
			rows.push(
				<div
					key="working"
					className="mx-0.5 my-2 flex max-w-full items-center gap-2 self-start text-sm text-muted-foreground"
				>
					<Avatar member={member} size={16} presence="thinking" />
					<span className="truncate shimmer">{room.liveLabel ?? "Thinking"}</span>
				</div>,
			);
		}
		// Whoever is on work for this thread, as a running trace line: their live face, the job, and the step they are on.
		busy.forEach(({ bot, job }, index) => {
			const own = bot.id === member.id;
			rows.push(
				<Trace
					key={`busy:${bot.id}:${job.id}`}
					className="work-trace my-2 max-w-[min(100%,560px)] gap-0.5 self-start text-sm"
				>
					<TraceLine status="running">
						<TraceIcon className="size-6">
							<LiveAvatar member={bot} size={24} alive={index === 0} />
						</TraceIcon>
						<TraceTitle>
							{own ? `Working on ${job.title}` : `${bot.name} is working on ${job.title}`}
						</TraceTitle>
					</TraceLine>
					{bot.action ? (
						<TraceLine className="pl-8 text-sm text-muted-foreground">
							<TraceTitle>{bot.action}</TraceTitle>
						</TraceLine>
					) : null}
				</Trace>,
			);
		});
		body = rows;
	}

	return (
		<div
			className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
			ref={scroller}
			onScroll={() => {
				const element = scroller.current;
				if (element !== null) {
					pinned.current =
						element.scrollHeight - element.scrollTop - element.clientHeight < PINNED_PX;
				}
			}}
		>
			<div
				className={cn(
					"transcript mx-auto flex max-w-[760px] flex-col px-4 pt-[calc(3.75rem+env(safe-area-inset-top))] sm:px-5 motion-safe:*:data-arrived:animate-arrive",
					className,
				)}
				aria-live="polite"
			>
				{body}
			</div>
		</div>
	);
}

function useJobRetry(jobId: string | null, retried: boolean) {
	const [retrying, setRetrying] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);

	const retry = async () => {
		setRetrying(true);
		setProblem(null);
		try {
			const response = await api(`/bot/v1/jobs/${encodeURIComponent(jobId ?? "")}/retry`, {
				method: "POST",
			});
			if (response.ok) return;
			setProblem(await errorMessage(response, "Could not start it again."));
		} catch {
			setProblem("Could not start it again.");
		}
		setRetrying(false);
	};

	return { again: retrying || retried, problem, retry };
}

function SentBubble({ text, old, pending }: { text: string; old?: boolean; pending?: boolean }) {
	return (
		<div
			className={cn(
				"group/msg flex max-w-full origin-bottom-right flex-row-reverse items-center gap-1 self-end",
				old && OLD,
			)}
		>
			<div className={cn(BUBBLE, YOURS, pending && "opacity-60")}>
				<MentionText text={text} onColor />
			</div>
		</div>
	);
}

function ConnectionCard({
	notice,
	name,
	old,
	store,
}: {
	notice: Notice;
	name: string;
	old: boolean | undefined;
	store: RoomStore;
}) {
	const { resend } = notice;
	const [copied, setCopied] = useState(false);
	const advice =
		resend === undefined
			? "Check your internet connection, then send a message to carry on."
			: notice.detail;
	const explanation = `The connection dropped before ${name} could finish. A VPN or firewall can cause this. Turn it off or switch networks, then try again.`;

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(explanation);
			setCopied(true);
			setTimeout(() => setCopied(false), 1400);
		} catch {
			// Clipboard access can be refused; the text is still selectable.
		}
	};

	return (
		<Card size="sm" className={cn(EVENT_CARD, "flex-col gap-0 px-4", old && OLD)}>
			<p className="m-0 flex items-center gap-2 font-medium">
				<TriangleAlertIcon className="size-4 flex-none text-destructive" />
				{notice.label}
			</p>
			<p className="m-0 mt-1 text-muted-foreground">{advice}</p>
			<Collapsible className="mt-3.5">
				<div className="flex min-h-8 items-center justify-between gap-3">
					<CollapsibleTrigger className="group/details flex cursor-pointer items-center gap-1.5 rounded-md font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
						View details
						<ChevronDownIcon className="size-3.5 text-muted-foreground transition-transform group-aria-expanded/details:rotate-180" />
					</CollapsibleTrigger>
					{resend === undefined ? null : (
						<Button onClick={() => void retryReply(store, resend)}>Try again</Button>
					)}
				</div>
				<CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0">
					<div className="mt-3 flex items-start gap-2 rounded-lg bg-secondary p-3 text-muted-foreground">
						<p className="m-0 min-w-0 flex-1">{explanation}</p>
						<Button
							variant="ghost"
							size="icon-xs"
							onClick={() => void copy()}
							aria-label={copied ? "Copied" : "Copy details"}
						>
							{copied ? <CheckIcon /> : <CopyIcon />}
						</Button>
					</div>
				</CollapsibleContent>
			</Collapsible>
		</Card>
	);
}

function JobCard({
	item,
	bot,
	onSelect,
}: {
	item: JobItem & { readonly old?: boolean };
	bot: Member | undefined;
	onSelect?: (id: string) => void;
}) {
	const { again, problem, retry } = useJobRetry(item.jobId, item.retried);
	const name = bot?.name ?? "A Bot";

	return (
		<Card size="sm" className={cn(EVENT_CARD, item.old && OLD)}>
			{bot === undefined ? null : <Avatar member={bot} size={28} />}
			<div className="min-w-0 flex-1">
				<div className="flex items-start gap-3">
					<p className="m-0 min-w-0 flex-1 font-medium wrap-anywhere">{item.title}</p>
					<p className="m-0 flex max-w-3/5 flex-none items-center gap-1.5 text-muted-foreground">
						{item.failed ? (
							<TriangleAlertIcon className="size-3.5 flex-none text-destructive" />
						) : (
							<CheckIcon className="size-3.5 flex-none text-success" />
						)}
						{item.failed ? `${name} couldn't finish` : `Done by ${name}`}
					</p>
				</div>
				<AnimatedCollapse>
					{item.failed ? <p className="m-0 mt-1 wrap-anywhere">{jobFailure(item.text)}</p> : null}
				</AnimatedCollapse>
				{item.failed ? null : (
					<div className="mt-1">
						<Prose text={item.text} />
					</div>
				)}
				{item.failed ? (
					<div className="mt-2.5 flex flex-wrap items-center gap-2">
						{again ? <span className="text-muted-foreground">Started again</span> : null}
						{!again && item.jobId !== null ? (
							<Button size="sm" onClick={() => void retry()}>
								Try again
							</Button>
						) : null}
						{bot !== undefined && onSelect !== undefined ? (
							<Button variant="secondary" size="sm" onClick={() => onSelect(bot.id)}>
								{`Open ${bot.name}`}
							</Button>
						) : null}
					</div>
				) : null}
				<AnimatedCollapse>
					{problem === null ? null : (
						<p className="m-0 mt-1.5 text-destructive" role="alert">
							{problem}
						</p>
					)}
				</AnimatedCollapse>
			</div>
		</Card>
	);
}

/** One line of a job's journal, as the server keeps it (see `agent/lib/journal.ts`). */
interface JournalLine {
	readonly at: string;
	readonly runToken: string;
	readonly kind:
		| "progress"
		| "decision"
		| "page"
		| "file"
		| "artifact"
		| "asked"
		| "handover"
		| "error";
	readonly text: string;
	readonly data?: Readonly<Record<string, string | number | boolean | null>>;
}

const JOURNAL_WORDS: Readonly<Record<JournalLine["kind"], string>> = {
	progress: "Did",
	decision: "Decided",
	page: "Opened",
	file: "Wrote",
	artifact: "Saved",
	asked: "Asked",
	handover: "Back",
	error: "Failed",
};

/**
 * A job's journal, read when its steps are opened and again while the job
 * is still going. Null until read, or when the job has none (older jobs): the
 * feed's lines stand in.
 */
function useJournal(
	jobId: string | null,
	open: boolean,
	live: boolean,
): { lines: readonly JournalLine[]; resumedFrom: number; rewoundBy: string | null } | null {
	const [journal, setJournal] = useState<{
		lines: readonly JournalLine[];
		resumedFrom: number;
		rewoundBy: string | null;
	} | null>(null);
	useEffect(() => {
		if (!open || jobId === null) return;
		let stopped = false;
		const read = async () => {
			try {
				const response = await api(`/bot/v1/jobs/${encodeURIComponent(jobId)}`);
				if (!response.ok) return;
				const body = (await response.json()) as {
					job?: {
						journal?: JournalLine[];
						resumedFrom?: number;
						rewound?: { by: string; index: number };
					};
				};
				const lines = body.job?.journal ?? [];
				const rewound = body.job?.rewound;
				const resumedFrom = body.job?.resumedFrom ?? 0;
				if (!stopped)
					setJournal(
						lines.length === 0
							? null
							: {
									lines,
									resumedFrom,
									rewoundBy:
										rewound !== undefined && rewound.index === resumedFrom ? rewound.by : null,
								},
					);
			} catch {
				// The feed's lines stay.
			}
		};
		void read();
		const timer = live ? setInterval(read, 5_000) : undefined;
		return () => {
			stopped = true;
			if (timer !== undefined) clearInterval(timer);
		};
	}, [jobId, open, live]);
	return journal;
}

/** A page line links to the page; the rest are text. The label already says the verb, so a line that repeats it drops it. */

const JOURNAL_ICONS: Readonly<Record<JournalLine["kind"], LucideIcon>> = {
	progress: CheckIcon,
	decision: GitBranchIcon,
	page: GlobeIcon,
	file: FilePenIcon,
	artifact: PaperclipIcon,
	asked: MessageCircleQuestionIcon,
	handover: HandIcon,
	error: TriangleAlertIcon,
};

/** A step's words, opening to the whole of them when they run past a line. */
function StepLine({
	icon: StepIcon,
	text,
	at,
	status,
	href,
}: {
	icon: LucideIcon;
	text: string;
	at: string;
	status?: "error";
	href?: string | null;
}) {
	const line = (
		<TraceLine {...(status === undefined ? {} : { status })}>
			<TraceIcon>
				<StepIcon />
			</TraceIcon>
			<TraceTitle>{text}</TraceTitle>
			<TraceDescription>{clock(new Date(at))}</TraceDescription>
		</TraceLine>
	);
	if (href) {
		return (
			<a href={href} target="_blank" rel="noreferrer noopener">
				{line}
			</a>
		);
	}
	if (text.length <= 90) return <div>{line}</div>;
	return (
		<TraceCollapsible>
			<TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>{text}</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}

/**
 * The steps a Bot logged for one job, as an AI Elements trace: one line with
 * the Bot's face, the job, where it stands and how many steps; open it for each
 * step, and a long step opens to its whole text.
 */
function StepsBlock({
	block,
	member,
	open,
	onToggle,
}: {
	block: StepsItem;
	member: Member;
	open: boolean;
	onToggle: () => void;
}) {
	const latest = block.events[block.events.length - 1];
	const title =
		block.events
			.map((event) => /"([^"]+)"/.exec(event.text)?.[1])
			.find((value) => value !== undefined) ?? "Work";
	const closed =
		latest !== undefined && ["job.done", "job.failed", "job.cancelled"].includes(latest.kind);
	const failed = latest?.kind === "job.failed";
	const journal = useJournal(block.jobId, open, !closed);
	if (latest === undefined) return null;
	const steps = block.events.filter(
		(event) => !["job.done", "job.failed", "job.cancelled"].includes(event.kind),
	);
	const count = journal?.lines.length ?? steps.length;
	const job = member.jobs.find((entry) => entry.id === block.jobId);
	const working = !closed && (job?.status === "running" || job?.status === "dispatched");
	let state = member.status === "paused" ? "Paused" : "Up next";
	if (working) state = "Working";
	else if (job?.status === "blocked") state = "Waiting";
	if (latest.kind === "job.done") state = "Done";
	if (latest.kind === "job.cancelled") state = "Cancelled";
	if (failed) state = "Couldn't finish";

	return (
		<Trace className="job-trace my-2 self-stretch text-sm">
			<TraceCollapsible open={open} onOpenChange={onToggle}>
				<TraceCollapsibleTrigger>
					<TraceLine status={failed ? "error" : undefined}>
						<TraceIcon>
							<Avatar
								member={member}
								size={16}
								presence={latest.kind === "job.done" ? "done" : member.presence}
							/>
						</TraceIcon>
						<TraceTitle className={working ? "shimmer" : "text-foreground"}>{title}</TraceTitle>
						<TraceDescription>
							{state} · {count} {count === 1 ? "step" : "steps"}
						</TraceDescription>
					</TraceLine>
				</TraceCollapsibleTrigger>
				<TraceCollapsibleContent>
					<Trace>
						{journal !== null
							? journal.lines.map((line, index) => (
									<JournalRow
										key={`${line.at}:${index}`}
										line={line}
										resumedHere={
											journal.resumedFrom > 0 && index === journal.resumedFrom
												? journal.rewoundBy === null
													? "Continued from here after a restart"
													: `Rewound to here by ${journal.rewoundBy}`
												: null
										}
										undoes={journal.lines.length - (index + 1)}
										onRewind={block.jobId ? () => rewindTo(block.jobId as string, index + 1) : null}
									/>
								))
							: steps.map((event) => (
									<StepLine
										key={event.id}
										icon={CheckIcon}
										text={
											event.kind === "job.progress"
												? event.text
												: `${STEP_WORDS[event.kind] ?? "Did"}: ${event.text}`
										}
										at={event.at}
									/>
								))}
						{closed ? (
							<StepLine
								icon={failed ? CircleXIcon : CircleCheckIcon}
								text={failed ? `Couldn't finish it. ${jobFailure(latest.text)}` : latest.text}
								at={latest.at}
								{...(failed ? { status: "error" as const } : {})}
							/>
						) : null}
					</Trace>
				</TraceCollapsibleContent>
			</TraceCollapsible>
			<AnimatedCollapse>
				{failed ? (
					<FailedWork
						// Without the key, a second failure would still say "Started again".
						key={latest.id}
						jobId={block.jobId}
						reason={jobFailure(latest.text)}
					/>
				) : null}
			</AnimatedCollapse>
		</Trace>
	);
}

function FailedWork({ jobId, reason }: { jobId: string | null; reason: string }) {
	const { again, problem, retry } = useJobRetry(jobId, false);
	return (
		<div className="flex flex-col items-start gap-2 pl-6 text-muted-foreground">
			<p className="m-0">
				{reason}
				{again ? null : " Try again to carry on from where it stopped."}
			</p>
			{again ? (
				<span>Started again</span>
			) : (
				<Button variant="secondary" size="sm" onClick={() => void retry()}>
					Try again
				</Button>
			)}
			<AnimatedCollapse gap={0.5}>
				{problem === null ? null : (
					<p className="m-0 text-destructive" role="alert">
						{problem}
					</p>
				)}
			</AnimatedCollapse>
		</div>
	);
}

/** Takes a job back to just after step `index` (1-based count of steps kept). */
async function rewindTo(jobId: string, index: number): Promise<string> {
	try {
		const response = await api(`/bot/v1/jobs/${encodeURIComponent(jobId)}/rewind`, {
			method: "POST",
			body: JSON.stringify({ index }),
		});
		const body = (await response.json().catch(() => null)) as {
			error?: string;
			files?: { restoredFrom?: number };
		} | null;
		if (!response.ok) return body?.error ?? "Could not rewind.";
		return body?.files?.restoredFrom !== undefined
			? "Rewound; files restored, starting again."
			: "Rewound and starting again. This job's files could not be put back.";
	} catch {
		return "Could not rewind. Check your connection and try again.";
	}
}

function JournalRow({
	line,
	resumedHere,
	undoes,
	onRewind,
}: {
	line: JournalLine;
	/** The divider above this line, where a later run picked the job up. */
	resumedHere: string | null;
	/** How many later steps a rewind to here would undo. */
	undoes: number;
	onRewind: (() => Promise<string>) | null;
}) {
	const [asking, setAsking] = useState(false);
	const [note, setNote] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const word = JOURNAL_WORDS[line.kind];
	const url =
		line.kind === "page" && typeof line.data?.url === "string" && /^https?:\/\//.test(line.data.url)
			? line.data.url
			: null;
	const said = line.text.startsWith(`${word} `) ? line.text.slice(word.length + 1) : line.text;
	// A page whose title came back as raw data reads as its address instead, or as "a page".
	const text = /^\s*[[{]/.test(said)
		? url === null
			? "a page"
			: url.replace(/^https?:\/\//, "").replace(/\/$/, "")
		: said;
	// Progress lines already say what was done ("Opened the page…"); the other kinds take their verb.
	const shown = line.kind === "progress" ? text : `${word} ${text}`;
	return (
		<>
			{resumedHere ? (
				<TraceLine role="separator">
					<TraceIcon>
						<HistoryIcon />
					</TraceIcon>
					<TraceTitle>{resumedHere}</TraceTitle>
				</TraceLine>
			) : null}
			<div className="group/step flex min-w-0 items-center gap-1.5 *:first:min-w-0">
				<StepLine
					icon={JOURNAL_ICONS[line.kind] ?? CheckIcon}
					text={shown}
					at={line.at}
					{...(line.kind === "error" ? { status: "error" as const } : {})}
					href={url}
				/>
				{onRewind !== null && undoes > 0 && !asking ? (
					<Button
						variant="ghost"
						size="xs"
						className="flex-none opacity-0 transition-opacity group-hover/step:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
						onClick={() => setAsking(true)}
						title="Take the job back to just after this step"
					>
						<RotateCcwIcon data-icon="inline-start" />
						Rewind to here
					</Button>
				) : null}
			</div>
			{asking && onRewind !== null ? (
				<div className="flex items-center gap-2 rounded-lg bg-secondary px-2 py-1.5 text-sm text-foreground">
					<span className="min-w-0 flex-1">
						Undo the {undoes} later {undoes === 1 ? "step" : "steps"}, put this job&apos;s files
						back as they were, and run it again from here? Emails already sent stay sent.
					</span>
					<Button
						variant="destructive"
						size="xs"
						disabled={busy}
						onClick={async () => {
							setBusy(true);
							setNote(await onRewind());
							setBusy(false);
							setAsking(false);
						}}
					>
						{busy ? "Rewinding…" : "Rewind"}
					</Button>
					<Button variant="ghost" size="xs" disabled={busy} onClick={() => setAsking(false)}>
						Keep
					</Button>
				</div>
			) : null}
			{note ? (
				<TraceLine>
					<TraceIcon>
						<HistoryIcon />
					</TraceIcon>
					<TraceTitle>{note}</TraceTitle>
				</TraceLine>
			) : null}
		</>
	);
}

function EmptyChat({
	member,
	showMore,
	onMore,
	onSuggest,
}: {
	member: Member;
	showMore: boolean;
	onMore: () => void;
	onSuggest: (text: string) => void;
}) {
	// A Bot's own first jobs come first; the usual ones follow under "Show more".
	const intro = member.profile?.intro ?? null;
	const all =
		intro === null ? suggestionsFor(member) : [...intro.starters, ...suggestionsFor(member)];
	const shown = showMore ? all : all.slice(0, intro === null ? 4 : intro.starters.length);
	return (
		<div className="m-auto w-[min(100%,460px)] px-5 py-10">
			<div className="mb-4 flex items-center gap-3">
				<Avatar member={member} size={40} />
				<div>
					<h2 className="m-0 text-sm font-medium">{member.name}</h2>
					<p className="mt-0.5 mb-0 text-sm text-muted-foreground">{member.title}</p>
				</div>
			</div>
			{intro ? <div className={cn(BUBBLE, THEIRS, "mb-4")}>{intro.hello}</div> : null}
			<div className="flex flex-col">
				<div className="mb-1.5 flex items-center gap-2 text-sm text-foreground">
					<FolderIcon className="size-4 text-muted-foreground" />
					{member.kind === "hq" ? "Get the team going" : `Ask ${member.name}`}
				</div>
				{shown.map((text) => (
					<button
						key={text}
						type="button"
						className="py-1.5 text-left text-sm text-foreground hover:text-muted-foreground"
						onClick={() => onSuggest(text)}
					>
						{text}
					</button>
				))}
				{all.length > shown.length ? (
					<button
						type="button"
						className="py-1.5 text-left text-sm text-faint hover:text-muted-foreground"
						onClick={onMore}
					>
						Show more
					</button>
				) : null}
			</div>
		</div>
	);
}

/**
 * Takes the thread back to this reply: what came after stays readable on the
 * old branch, and the next message carries on from here. Only on a Bot's reply
 * the stream recorded (the server finds it again by its event id); going back
 * to one of your own messages would leave a question hanging.
 */
function BranchButton({
	eventAt,
	store,
	disabled,
}: {
	eventAt: string;
	store: RoomStore;
	disabled: boolean;
}) {
	const [busy, setBusy] = useState(false);
	return (
		<Button
			variant="ghost"
			size="icon"
			className="flex-none text-muted-foreground opacity-0 transition-opacity group-focus-within/msg:opacity-100 group-hover/msg:opacity-100 pointer-coarse:opacity-100"
			aria-label="Branch from here"
			title={
				disabled ? "Wait for the reply to finish" : "Branch from here: carry on from this message"
			}
			disabled={disabled || busy}
			onClick={async () => {
				setBusy(true);
				await branchRoom(store, eventAt);
				setBusy(false);
			}}
		>
			<GitBranchIcon />
		</Button>
	);
}
