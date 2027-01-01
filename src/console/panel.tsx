"use client";

import { Field as FieldPrimitive } from "@base-ui/react/field";
import { Form } from "@base-ui/react/form";
import {
	ArrowRightLeftIcon,
	BellIcon,
	BrainIcon,
	CalendarClockIcon,
	CheckIcon,
	ChevronRightIcon,
	CoinsIcon,
	CpuIcon,
	DotIcon,
	FileIcon,
	FileTextIcon,
	FolderIcon,
	HandIcon,
	HistoryIcon,
	ImageIcon,
	ListIcon,
	LightbulbIcon,
	type LucideIcon,
	MailIcon,
	MonitorIcon,
	NotebookTextIcon,
	PencilIcon,
	PlayIcon,
	PlusIcon,
	SearchIcon,
	SparklesIcon,
	TableIcon,
	TriangleAlertIcon,
	UserIcon,
	XIcon,
} from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, requireText } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
} from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsIndicator, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { api, errorMessage, SignedOutError } from "./api";
import { Avatar } from "./avatar";
import { BrandMark } from "./brands";
import { Mascot } from "./mascot";
import { posterUrl } from "./computer/browser-app";
import { clock, libraryGroup, PRESENCE_LABEL, scheduleText, shortWhen } from "./format";
import { headline } from "./room-store";
import { RoutineDialog } from "./routine-dialog";
import { save, useSaved } from "./saved";
import type { ActivityEvent, Hover, LibraryItem, Member, Routine } from "./types";
import { modelsOf, tokens, usd } from "../../agent/lib/usage-format";

/**
 * What a member's model steps have cost, all time: which models, how many
 * tokens in and out, and the bill as the provider priced it. Nothing shows
 * until the first step has been counted.
 */
function UsageSection({ member }: { member: Member }) {
	const usage = member.usage;
	if (usage === undefined || usage.steps === 0) return null;
	const models = Object.entries(usage.models).sort((left, right) => right[1] - left[1]);
	return (
		<FoldingSection title="Usage" startOpen={false}>
			<ul className="m-0 list-none px-3 py-0">
				<ListRow
					icon={CpuIcon}
					title={
						models.length === 0
							? "Model not reported"
							: models.length === 1
								? models[0]![0]
								: `${models.length} models`
					}
				>
					{models.length > 1
						? models.map(([model, steps]) => `${model} ×${steps}`).join(" · ")
						: `${usage.steps} model ${usage.steps === 1 ? "step" : "steps"}`}
				</ListRow>
				<ListRow
					icon={ArrowRightLeftIcon}
					title={`${tokens(usage.inputTokens)} in · ${tokens(usage.outputTokens)} out`}
				>
					{usage.cacheReadTokens > 0
						? `${tokens(usage.cacheReadTokens)} read from cache`
						: "no cache reads"}
					{(usage.cacheWriteTokens ?? 0) > 0
						? ` · ${tokens(usage.cacheWriteTokens ?? 0)} written`
						: ""}
				</ListRow>
				<ListRow icon={CoinsIcon} title={usd(usage.costUsd)}>
					{usage.costUsd === 0 && usage.steps > 0
						? "AI Gateway did not report a cost"
						: `as ${modelsOf(usage) ?? "the provider"} priced it`}
				</ListRow>
			</ul>
		</FoldingSection>
	);
}

/** A titled block of the panel body. */
function Section({
	title,
	className,
	children,
}: {
	title?: string;
	className?: string;
	children: ReactNode;
}) {
	return (
		<section className={cn("mb-4", className)}>
			{title ? (
				<h3 className="m-0 mb-2 px-3 text-sm font-medium text-muted-foreground">{title}</h3>
			) : null}
			{children}
		</section>
	);
}

function FoldingSection({
	title,
	startOpen = true,
	children,
}: {
	title: string;
	startOpen?: boolean;
	children: ReactNode;
}) {
	return (
		<Collapsible defaultOpen={startOpen} render={<section className="mb-4" />}>
			<h3 className="m-0 mb-2 flex px-3 text-sm font-medium text-muted-foreground">
				<CollapsibleTrigger className="group/fold relative flex items-center gap-1 rounded-md outline-none after:absolute after:-inset-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
					{title}
					<ChevronRightIcon className="size-4 text-faint transition-transform duration-200 group-aria-expanded/fold:rotate-90 motion-reduce:transition-none" />
				</CollapsibleTrigger>
			</h3>
			<CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
				{children}
			</CollapsibleContent>
		</Collapsible>
	);
}

const ITEMS_SHOWN = 3;

function ItemsSection<Item>({
	title,
	items,
	startOpen,
	children,
}: {
	title: string;
	items: readonly Item[];
	startOpen?: boolean;
	children: (shown: readonly Item[]) => ReactNode;
}) {
	const [showAll, setShowAll] = useState(false);
	if (items.length < 2) return <Section title={title}>{children(items)}</Section>;
	return (
		<FoldingSection title={title} startOpen={startOpen}>
			{children(showAll ? items : items.slice(0, ITEMS_SHOWN))}
			{items.length > ITEMS_SHOWN ? (
				<Button
					variant="ghost"
					size="xs"
					className="mt-0.5 ml-1 text-sm text-muted-foreground"
					onClick={() => setShowAll(!showAll)}
				>
					{showAll ? "Show less" : `Show ${items.length - ITEMS_SHOWN} more`}
				</Button>
			) : null}
		</FoldingSection>
	);
}

/** A line of a plain list: an icon, a line, and a quieter one under it. */
function ListRow({
	icon: RowIcon,
	title,
	children,
}: {
	icon: LucideIcon;
	title: ReactNode;
	children?: ReactNode;
}) {
	return (
		<li className="flex items-start gap-3 py-1.5">
			<span className="grid size-8 flex-none place-items-center rounded-lg bg-secondary text-muted-foreground">
				<RowIcon className="size-3.5" />
			</span>
			<div className="min-w-0">
				<span className="block text-sm [overflow-wrap:anywhere]">{title}</span>
				{children ? <span className="block text-sm text-muted-foreground">{children}</span> : null}
			</div>
		</li>
	);
}

/** A rounded card of rows: routines, files, the team. */
function CardList({ children }: { children: ReactNode }) {
	return (
		<ul className="m-0 list-none overflow-hidden rounded-2xl bg-card p-0 outline outline-1 -outline-offset-1 outline-border">
			{children}
		</ul>
	);
}

/** One row of a card list; rows after the first are divided by a hairline. */
function CardRow({ className, children }: { className?: string; children: ReactNode }) {
	return (
		<li
			className={cn(
				"flex items-center gap-3 border-t border-border px-3 py-2.5 first:border-t-0",
				className,
			)}
		>
			{children}
		</li>
	);
}

/** A row's name and the line under it, clamped to two lines. */
function RowText({ title, children }: { title: ReactNode; children?: ReactNode }) {
	return (
		<span className="block min-w-0 flex-1">
			<b className="block truncate text-sm font-medium group-hover/row:underline group-hover/row:underline-offset-2">
				{title}
			</b>
			{children ? (
				<span className="line-clamp-2 block text-sm text-muted-foreground [overflow-wrap:anywhere]">
					{children}
				</span>
			) : null}
		</span>
	);
}

type PanelView = "activity" | "library" | "team" | "profile";

const BOT_TABS = [
	{ id: "activity", label: "Activity" },
	{ id: "library", label: "Library" },
	{ id: "profile", label: "Profile" },
] as const;
const HQ_TABS = [
	{ id: "activity", label: "Activity" },
	{ id: "team", label: "Team" },
] as const;

/** The view a member shows when asked for one it does not have. */
function viewFor(member: Pick<Member, "kind">, view: PanelView): PanelView {
	const tabs = member.kind === "hq" ? HQ_TABS : BOT_TABS;
	return tabs.some((tab) => tab.id === view) ? view : "activity";
}

/** Lighter in the morning, darker at night: the Bot's computer keeps its own time. */
function period(hour: number): string {
	if (hour >= 6 && hour < 11) return "morning";
	if (hour >= 11 && hour < 16) return "midday";
	if (hour >= 16 && hour < 19) return "evening";
	if (hour >= 19 && hour < 22) return "dusk";
	return "night";
}

export function Wallpaper() {
	const id = useId().replaceAll(":", "");
	const time = period(new Date().getHours());
	const band = `var(--wallpaper-${time}-band)`;
	const curve = "M-12 -8 C 42 6, 58 52, 92 78 S 150 108, 176 104";
	return (
		<svg
			className="absolute inset-0 size-full"
			viewBox="0 0 160 100"
			preserveAspectRatio="xMidYMid slice"
			aria-hidden="true"
		>
			<defs>
				<linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
					<stop offset="0" style={{ stopColor: `var(--wallpaper-${time}-from)` }} />
					<stop offset="1" style={{ stopColor: `var(--wallpaper-${time}-to)` }} />
				</linearGradient>
				<filter id={`b${id}`} x="-30%" y="-30%" width="160%" height="160%">
					<feGaussianBlur stdDeviation="4" />
				</filter>
			</defs>
			<rect width="160" height="100" fill={`url(#g${id})`} />
			<path
				d={curve}
				fill="none"
				style={{ stroke: band }}
				strokeWidth={16}
				opacity={0.5}
				filter={`url(#b${id})`}
			/>
			<path d={curve} fill="none" style={{ stroke: band }} strokeWidth={1.4} opacity={0.85} />
		</svg>
	);
}

/** The latest still frame of the team's screen, swapped in only once it has loaded. */
export function useScreen(member: Member): string | null {
	const url = posterUrl(member);
	const [loaded, setLoaded] = useState<string | null>(null);

	useEffect(() => {
		if (url === null) return;
		let cancelled = false;
		const probe = new Image();
		probe.onload = () => {
			if (!cancelled) setLoaded(url);
		};
		probe.src = url;
		return () => {
			cancelled = true;
		};
	}, [url]);

	if (url === null || loaded === null) return null;
	// Keep this thread's previous frame up while the next one loads.
	return loaded.split("?t=")[0] === url.split("?t=")[0] ? loaded : null;
}

function showView(view: PanelView) {
	save("bot.tab", view);
}

// The sidebar can request editing before the panel mounts. Keep the target across remounts.
export function useProfileEditor() {
	const [editingId, setEditingId] = useState<string | null>(null);
	const edit = (id: string) => {
		showView("profile");
		setEditingId(id);
	};
	return { editingId, edit, setEditingId };
}

export function DetailsPanel({
	member,
	members,
	activity,
	user,
	profileEditor,
	onClose,
	onSelect,
	onTakeover,
	onOpenMemory,
	onChanged,
	onHover,
}: {
	member: Member;
	members: readonly Member[];
	activity: readonly ActivityEvent[];
	user: string;
	profileEditor: ReturnType<typeof useProfileEditor>;
	onClose: () => void;
	onSelect: (id: string) => void;
	onTakeover: () => void;
	onOpenMemory: (listKey: string) => void;
	onChanged: () => Promise<void>;
	onHover: (hover: Hover | null) => void;
}) {
	const view = useSaved("bot.tab", "activity") as PanelView;
	const tabs = member.kind === "hq" ? HQ_TABS : BOT_TABS;
	const shown = viewFor(member, view);
	const paused = member.status === "paused";
	const dot = paused ? "paused" : member.presence;
	const [faceInBar, setFaceInBar] = useState(false);
	const [tabsInBar, setTabsInBar] = useState(false);
	const bar = useRef<HTMLDivElement>(null);
	const body = useRef<HTMLDivElement>(null);
	const hero = useRef<HTMLDivElement>(null);
	const face = useRef<HTMLDivElement>(null);

	const onScroll = () => {
		if (bar.current === null || hero.current === null || face.current === null) return;
		const barBottom = bar.current.getBoundingClientRect().bottom;
		setFaceInBar(face.current.getBoundingClientRect().bottom <= barBottom);
		setTabsInBar(hero.current.getBoundingClientRect().bottom <= barBottom);
	};

	const changeTab = (value: PanelView) => {
		showView(value);
		profileEditor.setEditingId(null);
		if (body.current === null || hero.current === null) return;
		body.current.scrollTop = Math.min(body.current.scrollTop, hero.current.offsetHeight);
	};

	const editing = profileEditor.editingId === member.id;
	const editProfile = () => profileEditor.edit(member.id);

	const tabList = (
		<motion.div layoutId="details-tabs" layoutDependency={tabsInBar}>
			<TabsList
				aria-label={`${member.name}'s details`}
				className="relative flex w-fit gap-0.5 rounded-xl bg-secondary p-1 group-data-horizontal/tabs:h-9"
			>
				{tabs.map((entry) => (
					<TabsTrigger
						key={entry.id}
						value={entry.id}
						className="relative z-1 h-7 rounded-lg px-1.5 text-sm text-muted-foreground @2xs:px-2.5 sm:px-2.5 data-active:bg-transparent data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-transparent"
					>
						{entry.label}
					</TabsTrigger>
				))}
				<TabsIndicator className="rounded-lg bg-card shadow-raised dark:bg-selected dark:shadow-none" />
			</TabsList>
		</motion.div>
	);

	return (
		<aside
			className="panel @container flex min-h-0 w-full min-w-0 flex-1 flex-col bg-panel sm:bg-popover lg:w-(--panel-width,300px) lg:bg-panel lg:border-l lg:pt-[env(safe-area-inset-top)] lg:pb-2.5"
			aria-label="Details"
		>
			<MotionConfig transition={{ type: "spring", duration: 0.35, bounce: 0 }} reducedMotion="user">
				<Tabs
					value={shown}
					onValueChange={(value) => changeTab(value as PanelView)}
					className="min-h-0 flex-1 gap-0"
				>
					<div
						ref={bar}
						className={cn(
							"relative z-1 flex h-12 flex-none items-center px-4 transition-shadow duration-200 sm:h-14",
							faceInBar || tabsInBar
								? "bg-panel shadow-[inset_0_-1px_var(--border)] sm:bg-popover lg:bg-panel"
								: "sm:invisible",
						)}
					>
						<AnimatePresence initial={false}>
							{faceInBar ? (
								<motion.div
									key="face"
									className={cn(
										"flex min-w-0 flex-1 items-center gap-2",
										tabsInBar && "hidden @min-[21rem]:flex",
									)}
									initial={{ opacity: 0, y: 6 }}
									animate={{ opacity: 1, y: 0 }}
									exit={{ opacity: 0, y: 6 }}
								>
									<Avatar member={member} size={24} />
									<span
										className={cn(
											"truncate pr-2 text-sm font-medium",
											tabsInBar && "hidden @lg:block",
										)}
									>
										{member.name}
									</span>
								</motion.div>
							) : null}
						</AnimatePresence>
						{tabsInBar ? tabList : null}
						<div className={cn("ml-auto flex justify-end", tabsInBar && "flex-1")}>
							<Button
								variant="ghost"
								size="icon"
								className="-mr-1 text-muted-foreground sm:hidden"
								aria-label="Close"
								title="Close"
								onClick={onClose}
							>
								<XIcon />
							</Button>
						</div>
					</div>
					<div
						ref={body}
						className="-mt-8 flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto sm:-mt-14"
						onScroll={onScroll}
					>
						<div ref={hero} className="flex flex-col items-center px-4 pb-3.5 text-center">
							<div
								ref={face}
								data-base-ui-swipe-ignore
								className="hero-face group/face relative rounded-full p-1.5"
							>
								<Mascot
									member={member}
									size={68}
									onPress={member.kind === "bot" ? editProfile : undefined}
								/>
								{member.kind === "bot" ? (
									<button
										type="button"
										className="absolute right-0.5 bottom-1 z-1 grid size-[22px] cursor-pointer place-items-center rounded-full bg-card text-muted-foreground opacity-0 shadow-float transition-[opacity,transform] duration-150 group-hover/face:opacity-100 hover:scale-[1.08] hover:text-foreground focus-visible:opacity-100"
										aria-label={`Edit ${member.name}'s profile`}
										title="Edit profile"
										onClick={editProfile}
									>
										<PencilIcon className="size-3" />
									</button>
								) : null}
							</div>
							<h2 className={cn("m-0 mt-1 text-sm font-medium", faceInBar && "invisible")}>
								{member.name}
							</h2>
							<p className="m-0 mt-0.5 max-w-full truncate text-sm text-faint">{member.title}</p>
							<p className="m-0 mt-1.5 inline-flex max-w-full items-center gap-1.5 text-sm text-muted-foreground">
								<i
									className={cn(
										"size-2 flex-none rounded-full bg-faint",
										(dot === "working" || dot === "thinking") &&
											"bg-success motion-safe:animate-panel-pulse",
										dot === "waiting" && "bg-warning",
										dot === "blocked" && "bg-destructive",
										(dot === "idle" || dot === "done") && "bg-success opacity-70",
									)}
								/>
								<span className="flex-none whitespace-nowrap">
									{paused ? "Paused" : PRESENCE_LABEL[member.presence]}
								</span>
							</p>
						</div>
						<div className="mb-1 flex h-9 flex-none justify-center">
							{tabsInBar ? null : tabList}
						</div>
						<TabsContent
							value={shown}
							key={`${member.id}:${shown}`}
							className={cn(
								"px-4 pt-3 pb-6 text-sm motion-safe:animate-panel-tab",
								"data-[activation-direction=left]:[--tab-offset:-12px] data-[activation-direction=right]:[--tab-offset:12px]",
								shown === "profile" && "flex flex-col",
							)}
						>
							{shown === "activity" ? (
								<ActivityTab
									member={member}
									members={members}
									activity={activity}
									user={user}
									onTakeover={onTakeover}
									onChanged={onChanged}
								/>
							) : null}
							{shown === "library" ? <LibraryTab member={member} activity={activity} /> : null}
							{shown === "profile" ? (
								<SettingsPanel
									member={member}
									onOpenMemory={onOpenMemory}
									onChanged={onChanged}
									editing={editing}
									onEditingDone={() => profileEditor.setEditingId(null)}
								/>
							) : null}
							{shown === "team" ? (
								<TeamTab member={member} members={members} onSelect={onSelect} onHover={onHover} />
							) : null}
						</TabsContent>
					</div>
				</Tabs>
			</MotionConfig>
		</aside>
	);
}

/** What each kind of feed line looks like on the timeline. */
const ACTIVITY_ICON: Readonly<Record<string, LucideIcon>> = {
	"job.assigned": PlusIcon,
	"job.started": PlayIcon,
	"job.progress": CheckIcon,
	"job.artifact": FileIcon,
	"job.blocked": TriangleAlertIcon,
	"job.done": CheckIcon,
	"job.failed": TriangleAlertIcon,
	"job.cancelled": XIcon,
	"job.learned": SparklesIcon,
	"job.rewound": HistoryIcon,
	"job.stranded": HistoryIcon,
	"job.crashed": TriangleAlertIcon,
	"job.moved": HistoryIcon,
	"memory.saved": BrainIcon,
	"bot.hired": UserIcon,
	"bot.updated": PencilIcon,
	"bot.retired": XIcon,
	"input.requested": HandIcon,
	"computer.takeover": MonitorIcon,
	"computer.handback": MonitorIcon,
	"computer.restored": MonitorIcon,
	"computer.failed": TriangleAlertIcon,
	"team.message": MailIcon,
	"push.sent": BellIcon,
};

function dayLabel(at: string): string {
	const day = new Date(at);
	const today = new Date();
	const yesterday = new Date(today.getTime() - 86_400_000);
	if (day.toDateString() === today.toDateString()) return "Today";
	if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
	return day.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * What is coming up, the computer, and what the member has been doing, newest
 * first and grouped by day.
 */
function ActivityTab({
	member,
	members,
	activity,
	user,
	onTakeover,
	onChanged,
}: {
	member: Member;
	members: readonly Member[];
	activity: readonly ActivityEvent[];
	user: string;
	onTakeover: () => void;
	onChanged: () => Promise<void>;
}) {
	const events = useMemo(() => {
		const mine = activity.filter((event) =>
			member.kind === "hq" ? /^(job|bot|computer)\./.test(event.kind) : event.botId === member.id,
		);
		return [...mine].sort((left, right) => right.at.localeCompare(left.at));
	}, [activity, member]);
	const days: { label: string; events: ActivityEvent[] }[] = [];
	for (const event of events) {
		const label = dayLabel(event.at);
		const last = days[days.length - 1];
		if (last !== undefined && last.label === label) last.events.push(event);
		else days.push({ label, events: [event] });
	}
	return (
		<>
			<UpcomingSection member={member} onChanged={onChanged} />
			<ComputerSection member={member} members={members} user={user} onTakeover={onTakeover} />
			{events.length === 0 ? (
				<EmptyTab
					icon={ListIcon}
					title="Nothing yet"
					text={
						member.kind === "hq"
							? "Work the team does shows up here."
							: `What ${member.name} does shows up here.`
					}
				/>
			) : null}
			{days.map((day, index) => (
				<ItemsSection key={day.label} title={day.label} items={day.events} startOpen={index === 0}>
					{(shown) => (
						<ul className="m-0 flex list-none flex-col gap-3 px-3 py-0">
							{shown.map((event) => {
								const { title, detail } = headline(event);
								const bad =
									event.kind === "job.failed" ||
									event.kind === "job.crashed" ||
									event.kind === "computer.failed";
								const EventIcon = ACTIVITY_ICON[event.kind] ?? DotIcon;
								return (
									<li key={event.id} className="flex items-start gap-3">
										<span
											className={cn(
												"grid size-8 flex-none place-items-center rounded-lg bg-secondary text-muted-foreground",
												bad && "text-destructive",
												event.kind === "job.done" && "text-success",
											)}
										>
											<EventIcon className="size-3.5" />
										</span>
										<div className="flex min-w-0 flex-col">
											<span className="text-sm [overflow-wrap:anywhere]">{title}</span>
											{detail === "" ? null : (
												<span className="line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">
													{detail}
												</span>
											)}
											<time className="mt-0.5 text-sm text-faint tabular-nums">
												{clock(new Date(event.at))}
											</time>
										</div>
									</li>
								);
							})}
						</ul>
					)}
				</ItemsSection>
			))}
		</>
	);
}

function EmptyTab({
	icon: TabIcon,
	title,
	text,
	children,
}: {
	icon: LucideIcon;
	title: string;
	text: string;
	children?: ReactNode;
}) {
	return (
		<div className="flex flex-col items-center gap-1 px-3 py-7 text-center text-muted-foreground">
			<TabIcon className="mb-1 size-6 text-muted-foreground" />
			<b className="text-sm font-medium text-foreground">{title}</b>
			<span className="max-w-[240px] text-sm">{text}</span>
			{children}
		</div>
	);
}

/** The member's routines, each a press away from changing, or a hint while it has none. */
function UpcomingSection({
	member,
	onChanged,
}: {
	member: Member;
	onChanged: () => Promise<void>;
}) {
	const paused = member.status === "paused";
	const [editing, setEditing] = useState<Routine | null>(null);
	const [editOpen, setEditOpen] = useState(false);
	const edit = (routine: Routine) => {
		setEditing(routine);
		setEditOpen(true);
	};
	return (
		<>
			{member.routines.length === 0 ? (
				<Section title="Upcoming">
					<p className="m-0 flex items-center gap-3 rounded-2xl bg-card px-3 py-4 text-sm text-muted-foreground outline outline-1 -outline-offset-1 outline-border">
						<CalendarClockIcon className="size-4 flex-none" />
						No routines yet
					</p>
				</Section>
			) : (
				<ItemsSection title="Upcoming" items={member.routines}>
					{(shown) => (
						<CardList>
							{shown.map((routine) => (
								<CardRow key={routine.jobId}>
									<RowText title={routine.title}>{scheduleText(routine, paused)}</RowText>
									<Button
										variant="secondary"
										size="xs"
										className="rounded-full"
										onClick={() => edit(routine)}
										title="Change when it runs, or stop it"
									>
										Edit
									</Button>
								</CardRow>
							))}
						</CardList>
					)}
				</ItemsSection>
			)}
			<RoutineDialog
				open={editOpen}
				routine={editing}
				member={member}
				onClose={() => setEditOpen(false)}
				onChanged={onChanged}
			/>
		</>
	);
}

function FileTile({ mediaType }: { mediaType: string }) {
	let icon = <FileIcon className="size-4 text-muted-foreground" />;
	if (mediaType.startsWith("image/")) icon = <ImageIcon className="size-4 text-info" />;
	else if (mediaType.startsWith("text/csv")) icon = <TableIcon className="size-4 text-success" />;
	else if (mediaType === "application/pdf")
		icon = <FileTextIcon className="size-4 text-destructive" />;
	else if (/^text\/(plain|markdown)/.test(mediaType))
		icon = <NotebookTextIcon className="size-4 text-warning" />;
	return (
		<span className="grid size-[26px] flex-none place-items-center rounded-md border border-border bg-secondary">
			{icon}
		</span>
	);
}

function LibraryRow({ item }: { item: LibraryItem }) {
	return (
		<CardRow>
			<a
				href={item.kind === "page" ? item.url : `/bot/v1/artifacts/${encodeURIComponent(item.id)}`}
				target="_blank"
				rel="noopener noreferrer"
				className="group/row flex w-full min-w-0 items-center gap-2.5 text-left text-inherit no-underline"
			>
				{item.kind === "page" ? (
					<BrandMark brand={item.app.catalog} label={item.app.label} url={item.app.url} size={26} />
				) : (
					<FileTile mediaType={item.mediaType} />
				)}
				<RowText title={item.name}>
					<span className="flex">
						{item.job === null ? null : (
							<>
								<span className="truncate">{item.job}</span>
								<span className="flex-none whitespace-pre"> · </span>
							</>
						)}
						<span className="flex-none">{shortWhen(item.at)}</span>
					</span>
				</RowText>
				<ChevronRightIcon className="size-4 flex-none text-faint" />
			</a>
		</CardRow>
	);
}

function LibraryList({ items }: { items: readonly LibraryItem[] }) {
	return (
		<CardList>
			{items.map((item) => (
				<LibraryRow key={item.id} item={item} />
			))}
		</CardList>
	);
}

function LibraryTab({ member, activity }: { member: Member; activity: readonly ActivityEvent[] }) {
	const [items, setItems] = useState<readonly LibraryItem[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [query, setQuery] = useState("");
	const lastSaved = activity.findLast(
		(event) => event.kind === "job.artifact" && event.botId === member.id,
	)?.id;

	const load = useCallback(async () => {
		try {
			const response = await api(`/bot/v1/bots/${encodeURIComponent(member.id)}/library`);
			if (!response.ok) throw new Error(`library ${response.status}`);
			const body = (await response.json()) as { items: LibraryItem[] };
			setItems(body.items);
		} catch (error) {
			if (!(error instanceof SignedOutError)) setFailed(true);
		}
	}, [member.id]);

	useEffect(() => {
		void load();
	}, [load, lastSaved]);

	const tryAgain = () => {
		setFailed(false);
		void load();
	};

	if (items === null && failed) {
		return (
			<EmptyTab
				icon={FolderIcon}
				title="Couldn't open the Library"
				text="Check your connection, then try again."
			>
				<Button variant="secondary" size="sm" className="mt-2" onClick={tryAgain}>
					Try again
				</Button>
			</EmptyTab>
		);
	}
	if (items === null) {
		return (
			<div role="status" aria-label="Loading the Library">
				<Skeleton className="h-8 rounded-lg" />
				<Skeleton className="mt-11 h-46 rounded-2xl" />
			</div>
		);
	}
	if (items.length === 0) {
		return (
			<EmptyTab
				icon={FolderIcon}
				title="Nothing here yet"
				text={`Files ${member.name} saves and pages it makes in your apps land here.`}
			/>
		);
	}

	const needle = query.trim().toLowerCase();
	const matches = items.filter((item) =>
		[item.name, item.job ?? "", shortWhen(item.at), libraryGroup(item.at)]
			.join(" ")
			.toLowerCase()
			.includes(needle),
	);
	const groups = [...new Set(matches.map((item) => libraryGroup(item.at)))].map((title) => ({
		title,
		items: matches.filter((item) => libraryGroup(item.at) === title),
	}));

	return (
		<>
			<InputGroup className="mb-4 border-transparent bg-secondary dark:bg-secondary">
				<InputGroupAddon className="pl-3">
					<SearchIcon />
				</InputGroupAddon>
				<InputGroupInput
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					placeholder="Search files, pages or jobs"
					aria-label="Search the Library"
				/>
				{query === "" ? null : (
					<InputGroupAddon align="inline-end">
						<InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setQuery("")}>
							<XIcon />
						</InputGroupButton>
					</InputGroupAddon>
				)}
			</InputGroup>
			{matches.length === 0 ? (
				<EmptyTab
					icon={SearchIcon}
					title="Nothing found"
					text="Try part of the name, or the job it came from."
				/>
			) : null}
			{groups.map((group, index) =>
				needle === "" ? (
					<ItemsSection
						key={group.title}
						title={group.title}
						items={group.items}
						startOpen={index < 2}
					>
						{(shown) => <LibraryList items={shown} />}
					</ItemsSection>
				) : (
					<Section key={group.title} title={group.title}>
						<LibraryList items={group.items} />
					</Section>
				),
			)}
		</>
	);
}

function TeamTab({
	member,
	members,
	onSelect,
	onHover,
}: {
	member: Member;
	members: readonly Member[];
	onSelect: (id: string) => void;
	onHover: (hover: Hover | null) => void;
}) {
	const bots = members.filter((entry) => entry.kind === "bot");
	const waiting = bots.filter((bot) => bot.presence === "waiting" || bot.pending > 0);
	return (
		<>
			{waiting.length === 0 ? null : (
				<ItemsSection title="Waiting on you" items={waiting}>
					{(shown) => (
						<CardList>
							{shown.map((bot) => (
								<CardRow key={bot.id}>
									<TeamRow bot={bot} presence="waiting" onSelect={onSelect} onHover={onHover}>
										{bot.action ?? "Needs a decision"}
									</TeamRow>
								</CardRow>
							))}
						</CardList>
					)}
				</ItemsSection>
			)}
			{bots.length === 0 ? (
				<Section title="Team">
					<EmptyTab
						icon={UserIcon}
						title="No Bots yet"
						text="Ask HQ to hire one, or press + in the sidebar."
					/>
				</Section>
			) : (
				<ItemsSection title="Team" items={bots}>
					{(shown) => (
						<CardList>
							{shown.map((bot) => (
								<CardRow key={bot.id}>
									<TeamRow bot={bot} onSelect={onSelect} onHover={onHover}>
										{bot.status === "paused" ? "Paused" : PRESENCE_LABEL[bot.presence]} ·{" "}
										{bot.action ?? bot.title}
									</TeamRow>
								</CardRow>
							))}
						</CardList>
					)}
				</ItemsSection>
			)}
			<UsageSection member={member} />
		</>
	);
}

/** A teammate in HQ's team list: face, name, and what they are up to; opens their thread. */
function TeamRow({
	bot,
	presence,
	onSelect,
	onHover,
	children,
}: {
	bot: Member;
	presence?: Member["presence"];
	onSelect: (id: string) => void;
	onHover: (hover: Hover | null) => void;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			className="group/row flex w-full min-w-0 items-center gap-2.5 text-left"
			onClick={() => onSelect(bot.id)}
		>
			<Avatar
				member={bot}
				size={26}
				{...(presence === undefined ? {} : { presence })}
				onHover={onHover}
			/>
			<RowText title={bot.name}>{children}</RowText>
		</button>
	);
}

function ComputerSection({
	member,
	members,
	user,
	onTakeover,
}: {
	member: Member;
	members: readonly Member[];
	user: string;
	onTakeover: () => void;
}) {
	const screen = useScreen(member);
	const working = usingScreen(member, members);
	const asleep =
		member.computer.browser !== "on" &&
		member.computer.browser !== "starting" &&
		member.computer.control === null &&
		!member.computer.active;
	const status =
		member.computer.control !== null
			? member.computer.control.by === user
				? "You're in control"
				: `${member.computer.control.by} has control`
			: working !== null
				? member.kind === "hq"
					? `${working.name} is working`
					: "Working"
				: member.computer.browser === "error"
					? "Off"
					: asleep
						? "Asleep"
						: "Awake";
	return (
		<Section title="Computer">
			<button
				type="button"
				className="flex w-full items-center gap-3 rounded-2xl bg-card p-3 text-left outline outline-1 -outline-offset-1 outline-border transition-colors hover:bg-accent"
				onClick={onTakeover}
			>
				<span className="flex min-w-0 flex-1 flex-col">
					<span className="truncate text-sm font-medium">
						{member.kind === "hq" ? "Team computer" : `${member.name}'s computer`}
					</span>
					<span className="truncate text-sm text-muted-foreground">{status}</span>
				</span>
				<span className="relative grid h-12 w-20 flex-none place-items-center overflow-hidden rounded-lg border border-border bg-secondary">
					{member.computer.browser === "error" ? (
						<TriangleAlertIcon className="size-5 text-destructive" />
					) : asleep ? (
						<SleepingFace />
					) : (
						<>
							<Wallpaper />
							{screen ? (
								// A live, authenticated, uncached frame: next/image would only get in the way.
								<img
									src={screen}
									alt=""
									className="absolute inset-0 size-full object-cover object-top"
								/>
							) : null}
						</>
					)}
				</span>
			</button>
		</Section>
	);
}

/** A small grey mascot, eyes shut, for a computer that is not running. */
function SleepingFace() {
	return (
		<svg className="size-11 overflow-visible text-faint" viewBox="0 0 48 48" aria-hidden="true">
			<path
				d="M24 8c8 9 13 14.6 13 21a13 13 0 0 1-26 0c0-6.4 5-12 13-21Z"
				fill="currentColor"
				className="origin-[50%_90%] [transform-box:fill-box] motion-safe:animate-panel-doze"
			/>
			<path
				d="M17.5 30.5q2.2 1.8 4.4 0M26.1 30.5q2.2 1.8 4.4 0"
				fill="none"
				stroke="var(--panel)"
				strokeWidth={2}
				strokeLinecap="round"
			/>
			<text
				x="35"
				y="12"
				className="fill-faint text-[8px] font-medium motion-safe:animate-panel-drift"
			>
				z
			</text>
			<text
				x="40"
				y="6"
				className="fill-faint text-[8px] font-medium motion-safe:animate-panel-drift motion-safe:[animation-delay:1.6s]"
			>
				z
			</text>
		</svg>
	);
}

function usingScreen(member: Member, members: readonly Member[]): Member | null {
	if (member.kind === "bot") return member.computer.active ? member : null;
	return members.find((entry) => entry.kind === "bot" && entry.computer.active) ?? null;
}

function SettingsPanel({
	member,
	onOpenMemory,
	onChanged,
	editing,
	onEditingDone,
}: {
	member: Member;
	onOpenMemory: (listKey: string) => void;
	onChanged: () => Promise<void>;
	editing: boolean;
	onEditingDone: () => void;
}) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const profile = member.profile;
	const paused = member.status === "paused";

	/** Saves the Bot's name, job, and instructions. The next message and the next job use them. */
	const saveProfile = async (form: HTMLFormElement) => {
		const data = new FormData(form);
		const field = (name: string) => String(data.get(name) ?? "").trim();
		setBusy(true);
		setError(null);
		try {
			const response = await api(`/bot/v1/bots/${encodeURIComponent(member.id)}`, {
				method: "PATCH",
				body: JSON.stringify({
					name: field("name"),
					role: field("role"),
					persona: field("persona"),
				}),
			});
			if (response.ok) {
				await onChanged();
				onEditingDone();
			} else {
				setError(await errorMessage(response, "Could not save the profile."));
			}
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError("Could not save the profile.");
		} finally {
			setBusy(false);
		}
	};

	const toggle = async () => {
		setBusy(true);
		setError(null);
		try {
			const response = await api(`/bot/v1/bots/${encodeURIComponent(member.id)}`, {
				method: "PATCH",
				body: JSON.stringify({ status: paused ? "active" : "paused" }),
			});
			if (response.ok) await onChanged();
			else setError(await errorMessage(response, "Could not change the Bot."));
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError("Could not change the Bot.");
		} finally {
			setBusy(false);
		}
	};

	if (editing && profile !== null) {
		return (
			<Form
				className="flex flex-1 flex-col gap-3"
				onSubmit={(event) => {
					event.preventDefault();
					void saveProfile(event.currentTarget);
				}}
			>
				<h3 className="m-0 text-sm font-medium">Edit profile</h3>
				<ProfileField
					label="Name"
					htmlFor={`${member.id}-name`}
					validate={requireText("Enter a name.")}
				>
					<Input
						id={`${member.id}-name`}
						name="name"
						defaultValue={member.name}
						maxLength={40}
						aria-required
						autoComplete="off"
					/>
				</ProfileField>
				<ProfileField
					label="Job"
					htmlFor={`${member.id}-role`}
					validate={requireText("Enter a job.")}
				>
					<Input
						id={`${member.id}-role`}
						name="role"
						defaultValue={member.title}
						maxLength={120}
						aria-required
						autoComplete="off"
					/>
				</ProfileField>
				<ProfileField
					label="How it should work"
					htmlFor={`${member.id}-persona`}
					validate={requireText("Write at least 20 characters.", 20)}
				>
					<FieldPrimitive.Control
						id={`${member.id}-persona`}
						name="persona"
						defaultValue={profile.persona}
						maxLength={4000}
						aria-required
						render={<Textarea rows={12} className="field-sizing-fixed resize-y text-sm" />}
					/>
				</ProfileField>
				<p className="m-0 text-sm text-faint">
					Applies from the next message and the next job. A job already running keeps what it
					started with.
				</p>
				<AnimatedCollapse gap={0.75}>
					{error ? (
						<p role="alert" className="m-0 text-sm text-destructive">
							{error}
						</p>
					) : null}
				</AnimatedCollapse>
				{/* -mx-4 and -mb-6 cancel the profile wrapper's px-4 and pb-6 in DetailsPanel; change them together. */}
				<div className="sticky bottom-0 -mx-4 -mb-6 mt-auto flex justify-end gap-2 border-t border-border bg-panel px-4 py-3 sm:bg-popover lg:bg-panel">
					<Button
						type="button"
						variant="secondary"
						disabled={busy}
						onClick={() => {
							onEditingDone();
							setError(null);
						}}
					>
						Cancel
					</Button>
					<Button type="submit" disabled={busy}>
						{busy ? "Saving…" : "Save"}
					</Button>
				</div>
			</Form>
		);
	}

	return (
		<>
			{profile ? (
				<>
					<Section>
						<CardList>
							<KnowledgeRow
								icon={FileTextIcon}
								title="Instructions"
								color="bg-(--instructions)"
								onClick={() => onOpenMemory(`${member.id}:instructions`)}
							/>
							<KnowledgeRow
								icon={LightbulbIcon}
								title="Playbook"
								color="bg-(--playbook)"
								onClick={() => onOpenMemory(`${member.id}:playbook`)}
							/>
						</CardList>
					</Section>
					<Section title="Record">
						<p className="m-0 px-3 text-sm whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">
							{`${profile.stats.jobsCompleted} done · ${profile.stats.jobsFailed} failed · joined ${shortWhen(profile.hiredAt)}`}
							{profile.createdBy === null ? "" : ` · created by ${profile.createdBy}`}
						</p>
					</Section>
				</>
			) : null}

			<Section>
				<Button variant="secondary" disabled={busy} onClick={() => void toggle()}>
					{paused ? `Resume ${member.name}` : `Pause ${member.name}`}
				</Button>
				<AnimatedCollapse>
					{error ? (
						<p role="alert" className="m-0 mt-1.5 text-sm text-destructive">
							{error}
						</p>
					) : null}
				</AnimatedCollapse>
			</Section>
			<UsageSection member={member} />
		</>
	);
}

/** A labelled control in the profile form. */
function ProfileField({
	label,
	htmlFor,
	validate,
	children,
}: {
	label: string;
	htmlFor: string;
	validate: FieldPrimitive.Root.Props["validate"];
	children: ReactNode;
}) {
	return (
		<Field compact validate={validate}>
			<Label htmlFor={htmlFor} className="text-sm font-normal text-muted-foreground">
				{label}
			</Label>
			{children}
		</Field>
	);
}

function KnowledgeRow({
	icon: RowIcon,
	title,
	color,
	onClick,
}: {
	icon: LucideIcon;
	title: string;
	color: string;
	onClick: () => void;
}) {
	return (
		<li className="border-t border-border first:border-t-0">
			<button
				type="button"
				className="flex w-full items-center gap-3 p-3 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
				onClick={onClick}
			>
				<span
					className={cn("grid size-9 flex-none place-items-center rounded-xl text-white", color)}
				>
					<RowIcon className="size-4" />
				</span>
				<span className="flex-1 font-medium">{title}</span>
				<ChevronRightIcon className="size-4 flex-none text-muted-foreground" />
			</button>
		</li>
	);
}
