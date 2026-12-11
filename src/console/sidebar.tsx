"use client";

import {
	ArrowUpIcon,
	BlocksIcon,
	BrainIcon,
	ChartColumnIcon,
	ChevronsUpDownIcon,
	CopyIcon,
	EllipsisIcon,
	EraserIcon,
	EyeOffIcon,
	FolderIcon,
	FolderMinusIcon,
	FolderPlusIcon,
	LogOutIcon,
	MailIcon,
	MailOpenIcon,
	MonitorIcon,
	MoonIcon,
	PencilIcon,
	PinIcon,
	PlusIcon,
	SearchIcon,
	SettingsIcon,
	SunIcon,
	SunMoonIcon,
	Trash2Icon,
	TriangleAlertIcon,
	UserIcon,
	XIcon,
} from "lucide-react";
import { type ComponentType, type ReactNode, useEffect, useRef, useState } from "react";

import { Avatar as UserAvatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuGroup,
	ContextMenuItem,
	ContextMenuLabel,
	ContextMenuSeparator,
	ContextMenuSub,
	ContextMenuSubContent,
	ContextMenuSubTrigger,
	ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

import { api, errorMessage, SignedOutError } from "./api";
import { InstallNote } from "./install-note";
import { LiveAvatar } from "./live-avatar";
import { shortWhen, withoutEmoji } from "./format";
import { PromptDialog, type Prompt } from "./prompt-dialog";
import { roomStore } from "./room-store";
import { useThemePreference } from "./theme";
import type { Board, Hover, Member, Profile } from "./types";

/** The roster: HQ, then pinned Bots, then each section, then the rest; hidden ones folded away. */
function grouped(rows: readonly Member[]) {
	const hq = rows.find((member) => member.kind === "hq") ?? null;
	const bots = rows.filter((member) => member.kind === "bot");
	const shown = bots.filter((member) => !member.hidden);
	const hidden = bots.filter((member) => member.hidden);
	const pinned = shown.filter((member) => member.pinned);
	const sections = new Map<string, Member[]>();
	const rest: Member[] = [];
	for (const member of shown) {
		if (member.pinned) continue;
		if (member.section === null) rest.push(member);
		else sections.set(member.section, [...(sections.get(member.section) ?? []), member]);
	}
	const named = [...sections.entries()].sort(([left], [right]) => left.localeCompare(right));
	return {
		hq,
		pinned,
		sections: named,
		rest,
		hidden,
		grouping: pinned.length > 0 || named.length > 0,
	};
}

/** Whether the team has connected any apps, for the account menu. */
function useAppsConnected(): boolean {
	const [connected, setConnected] = useState(false);
	useEffect(() => {
		let stopped = false;
		const read = async () => {
			try {
				const response = await api("/bot/v1/connectors");
				if (!response.ok) return;
				const body = (await response.json()) as { connectors?: { enabled: boolean }[] };
				if (!stopped && (body.connectors ?? []).some((connector) => connector.enabled))
					setConnected(true);
			} catch {
				// The button keeps what it said.
			}
		};
		void read();
		const onFocus = () => void read();
		window.addEventListener("focus", onFocus);
		return () => {
			stopped = true;
			window.removeEventListener("focus", onFocus);
		};
	}, []);
	return connected;
}

export function Sidebar({
	members,
	selectedId,
	user,
	profile,
	workspaceId,
	unread,
	onSelect,
	onHire,
	onConnectors,
	onMemory,
	onUsage,
	onSettings,
	onHover,
	onUnread,
	onChanged,
	onEditProfile,
	health,
	onClose,
}: {
	members: readonly Member[];
	selectedId: string;
	user: string;
	profile: Profile | null;
	workspaceId: string;
	/** Rooms the person marked unread, or that have not been opened since a mark. */
	unread: ReadonlySet<string>;
	onSelect: (id: string) => void;
	onHire: () => void;
	onConnectors: () => void;
	onMemory: () => void;
	onUsage: () => void;
	onSettings: () => void;
	onHover: (hover: Hover | null) => void;
	onUnread: (id: string, unread: boolean) => void;
	/** The roster changed on the server; re-read it. */
	onChanged: () => Promise<void>;
	/** Open this Bot's profile for editing in the details panel. */
	onEditProfile: (id: string) => void;
	/** Overdue work and dead runs; absent from a server that does not report them. */
	health?: Board["health"];
	onClose?: () => void;
}) {
	const [query, setQuery] = useState("");
	const [themePreference, changeThemePreference] = useThemePreference();
	const [prompt, setPrompt] = useState<Prompt | null>(null);
	const [showHidden, setShowHidden] = useState(false);
	const [notice, setNotice] = useState<string | null>(null);
	// The row or tile under the pointer, whose face is alive.
	const [hovered, setHovered] = useState<string | null>(null);
	const signOut = useRef<HTMLFormElement>(null);
	const connected = useAppsConnected();

	const needle = query.trim().toLowerCase();
	const rows = members.filter(
		(member) =>
			needle === "" ||
			member.name.toLowerCase().includes(needle) ||
			member.title.toLowerCase().includes(needle) ||
			(member.preview?.text ?? "").toLowerCase().includes(needle),
	);
	const groups = grouped(rows);
	const sectionNames = [
		...new Set(members.flatMap((member) => (member.section === null ? [] : [member.section]))),
	].sort();

	useEffect(() => {
		if (notice === null) return;
		const timer = window.setTimeout(() => setNotice(null), 5_000);
		return () => window.clearTimeout(timer);
	}, [notice]);

	/** One change to a Bot's record; the roster re-reads after. */
	const patch = async (
		member: Member,
		body: Record<string, unknown>,
		failing: string,
	): Promise<string | null> => {
		try {
			const response = await api(`/bot/v1/bots/${encodeURIComponent(member.id)}`, {
				method: "PATCH",
				body: JSON.stringify(body),
			});
			if (!response.ok) return await errorMessage(response, failing);
			await onChanged();
			return null;
		} catch (caught) {
			return caught instanceof SignedOutError ? null : failing;
		}
	};

	const act = async (work: Promise<string | null>) => {
		const problem = await work;
		if (problem !== null) setNotice(problem);
	};

	const pin = (member: Member) =>
		void act(patch(member, { pinned: !member.pinned }, "Could not pin the Bot."));

	const moveToSection = (member: Member, section: string | null) =>
		void act(patch(member, { section }, "Could not move the Bot."));

	const newSection = (member: Member) =>
		setPrompt({
			title: "New section",
			description: `${member.name} moves into it. Sections group Bots in the roster.`,
			label: "Section name",
			placeholder: "Sales",
			maxLength: 40,
			confirm: "Create",
			onConfirm: (value) => patch(member, { section: value }, "Could not create the section."),
		});

	const markUnread = (member: Member) => onUnread(member.id, !unread.has(member.id));

	const rename = (member: Member) =>
		setPrompt({
			title: "Rename Bot",
			description:
				"Bots are addressed by name in every thread, so pick one the team will recognise.",
			label: "Name",
			defaultValue: member.name,
			maxLength: 40,
			confirm: "Rename",
			onConfirm: (value) => patch(member, { name: value }, "Could not rename the Bot."),
		});

	const editProfile = (member: Member) => onEditProfile(member.id);

	const duplicate = (member: Member) =>
		void act(
			(async () => {
				try {
					const response = await api(`/bot/v1/bots/${encodeURIComponent(member.id)}/duplicate`, {
						method: "POST",
					});
					if (!response.ok) return await errorMessage(response, "Could not duplicate the Bot.");
					const created = (await response.json()) as { bot: { id: string } };
					await onChanged();
					// The copy opens with its profile in edit, since a copy is made to be changed.
					onEditProfile(created.bot.id);
					return null;
				} catch (caught) {
					return caught instanceof SignedOutError ? null : "Could not duplicate the Bot.";
				}
			})(),
		);

	const clearChat = (member: Member) =>
		setPrompt({
			title: `Clear chat with ${member.name}?`,
			description:
				member.kind === "hq"
					? "HQ's desk starts over: the conversation is cleared and its open one-off jobs are cancelled. The roster, finished work, and memory stay."
					: `${member.name}'s thread starts over: the conversation is cleared and its open one-off jobs are cancelled. ${member.name}, its finished work, and what it learned stay.`,
			confirm: "Clear chat",
			danger: true,
			onConfirm: async () => {
				try {
					const response = await api(`/bot/v1/rooms/${encodeURIComponent(member.room)}/reset`, {
						method: "POST",
					});
					if (!response.ok) return await errorMessage(response, "Could not clear the chat.");
					// The open transcript, if it is this one, empties at once rather than on the next poll.
					roomStore(member.room).restart();
					onUnread(member.id, false);
					await onChanged();
					return null;
				} catch (caught) {
					return caught instanceof SignedOutError ? null : "Could not clear the chat.";
				}
			},
		});

	const copyId = (member: Member) =>
		void act(
			navigator.clipboard
				.writeText(member.room)
				.then(() => {
					setNotice(`Copied ${member.room}`);
					return null;
				})
				.catch(() => `Could not copy. The conversation id is ${member.room}.`),
		);

	const hide = (member: Member) =>
		void act(patch(member, { hidden: !member.hidden }, "Could not hide the Bot."));

	const remove = (member: Member) =>
		setPrompt({
			title: `Delete ${member.name}?`,
			description: `${member.name} leaves the team for good: its open jobs are cancelled and what it learned is discarded. Its thread stays readable. Pausing keeps everything if you might want it back.`,
			confirm: "Delete",
			danger: true,
			onConfirm: async () => {
				try {
					const response = await api(`/bot/v1/bots/${encodeURIComponent(member.id)}`, {
						method: "DELETE",
					});
					if (!response.ok) return await errorMessage(response, "Could not delete the Bot.");
					await onChanged();
					if (member.id === selectedId) onSelect("hq");
					return null;
				} catch (caught) {
					return caught instanceof SignedOutError ? null : "Could not delete the Bot.";
				}
			},
		});

	const actions: RowActions = {
		pin,
		moveToSection,
		newSection,
		markUnread,
		rename,
		editProfile,
		duplicate,
		clearChat,
		copyId,
		hide,
		remove,
	};

	const row = (member: Member) => {
		const preview = withoutEmoji(member.preview?.text ?? member.title);
		const needsYou = member.pending > 0 || member.presence === "waiting";
		const isUnread = unread.has(member.id) && member.id !== selectedId;
		const paused = member.status === "paused";
		return (
			<ContextMenu key={member.id}>
				{/* A right-click anywhere on the row opens its menu; so does the ⋯ that appears on hover. */}
				<ContextMenuTrigger className="group/row relative select-auto">
					<button
						type="button"
						className="row flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-left aria-[current=false]:hover:bg-sidebar-accent aria-[current=true]:bg-selected"
						aria-current={member.id === selectedId}
						onClick={() => onSelect(member.id)}
						onPointerEnter={() => setHovered(member.id)}
						onPointerLeave={() => setHovered((current) => (current === member.id ? null : current))}
					>
						<span className="relative flex flex-none">
							<LiveAvatar
								member={member}
								size={48}
								alive={hovered === member.id}
								calling={needsYou}
								onHover={onHover}
							/>
							{isUnread ? (
								<span
									className="absolute -top-0.5 -right-0.5 size-3 rounded-full bg-destructive ring-2 ring-sidebar"
									aria-label="Unread"
								/>
							) : null}
						</span>
						<span className="min-w-0 flex-1 group-focus-within/row:pr-9 group-hover/row:pr-9 group-has-data-popup-open/row:pr-9">
							<span className="flex items-baseline gap-2">
								<span
									className={cn(
										"min-w-0 flex-1 truncate text-sm font-medium",
										paused && "text-muted-foreground",
									)}
								>
									{member.name}
									{member.pinned ? (
										<PinIcon
											className="ml-1 inline size-3 align-[-2px] text-faint"
											aria-label="Pinned"
										/>
									) : null}
								</span>
								<time className="flex-none text-sm text-muted-foreground tabular-nums group-hover/row:invisible group-has-data-popup-open/row:invisible group-data-popup-open/row:invisible">
									{shortWhen(member.preview?.at)}
								</time>
							</span>
							<span
								className={cn(
									"block truncate text-sm text-muted-foreground",
									needsYou && "text-warning",
								)}
							>
								{paused ? `Paused · ${preview}` : preview}
							</span>
						</span>
					</button>
					<DropdownMenu>
						<DropdownMenuTrigger
							render={
								<Button
									variant="ghost"
									size="icon"
									className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:bg-selected opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 group-data-popup-open/row:opacity-100 data-popup-open:opacity-100"
									aria-label={`Options for ${member.name}`}
								/>
							}
						>
							<EllipsisIcon />
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="w-auto min-w-56">
							<RowMenuItems
								kit={DROPDOWN_KIT}
								member={member}
								sections={sectionNames}
								isUnread={unread.has(member.id)}
								actions={actions}
							/>
						</DropdownMenuContent>
					</DropdownMenu>
				</ContextMenuTrigger>
				<ContextMenuContent className="w-auto min-w-56">
					<RowMenuItems
						kit={CONTEXT_KIT}
						member={member}
						sections={sectionNames}
						isUnread={unread.has(member.id)}
						actions={actions}
					/>
				</ContextMenuContent>
			</ContextMenu>
		);
	};

	const head = (title: string) => (
		<div className="px-2.5 pt-3 pb-1 text-xs font-medium text-faint">{title}</div>
	);

	const hoverBrief = (hover: Hover | null) => onHover(hover && { ...hover, brief: true });

	/** HQ, and the pinned Bots in a row that scrolls sideways, above the list: a click away. */
	const tile = (member: Member) => {
		const needsYou = member.pending > 0 || member.presence === "waiting";
		const isUnread = unread.has(member.id) && member.id !== selectedId;
		const isHq = member.kind === "hq";
		const face = (
			<button
				key={member.id}
				type="button"
				className={cn(
					"tile relative flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl p-2 transition-transform duration-150 active:scale-[0.97] aria-[current=false]:hover:bg-sidebar-accent aria-[current=true]:bg-selected",
					isHq ? "w-24" : "w-15.5 flex-none snap-start p-1",
				)}
				aria-current={member.id === selectedId}
				title={member.title}
				onClick={() => onSelect(member.id)}
				onPointerEnter={() => setHovered(member.id)}
				onPointerLeave={() => setHovered((current) => (current === member.id ? null : current))}
			>
				<span className="relative flex">
					<LiveAvatar
						member={member}
						size={isHq ? 80 : 40}
						alive={hovered === member.id}
						calling={needsYou}
						onHover={isHq ? onHover : hoverBrief}
					/>
					{needsYou || isUnread ? (
						<span
							className={cn(
								"absolute top-0 right-0 size-3.5 rounded-full ring-2 ring-sidebar",
								needsYou ? "bg-warning" : "bg-destructive",
							)}
							aria-label={needsYou ? "Needs you" : "Unread"}
						/>
					) : null}
				</span>
				<span className="max-w-full truncate text-sm text-muted-foreground">{member.name}</span>
			</button>
		);
		if (member.kind !== "bot") return face;
		return (
			<ContextMenu key={member.id}>
				<ContextMenuTrigger className="select-auto">{face}</ContextMenuTrigger>
				<ContextMenuContent className="w-auto min-w-56">
					<RowMenuItems
						kit={CONTEXT_KIT}
						member={member}
						sections={sectionNames}
						isUnread={unread.has(member.id)}
						actions={actions}
					/>
				</ContextMenuContent>
			</ContextMenu>
		);
	};

	const meName =
		profile === undefined || profile === null || profile.source === "none" ? "You" : profile.name;
	const workspaceName = workspaceId === "default" ? "Personal workspace" : workspaceId;

	const saveName = async (name: string): Promise<string | null> => {
		try {
			const response = await api("/bot/v1/profile", {
				method: "PATCH",
				body: JSON.stringify({ name }),
			});
			if (!response.ok) return await errorMessage(response, "Could not set your name.");
			await onChanged();
			return null;
		} catch (caught) {
			return caught instanceof SignedOutError ? null : "Could not set your name.";
		}
	};

	const changeName = () =>
		setPrompt({
			title: meName === "You" ? "Set your name" : "Change your name",
			label: "Name",
			defaultValue: profile?.source === "workspace" ? profile.name : "",
			placeholder: "Your name",
			maxLength: 80,
			confirm: "Update",
			onConfirm: saveName,
		});
	const avatar = (className: string) => (
		<UserAvatar className={className}>
			{profile?.avatarUrl ? <AvatarImage src={profile.avatarUrl} alt="" /> : null}
			<AvatarFallback className="bg-linear-135 from-(--account-avatar-from) to-(--account-avatar-to) text-xs font-medium text-white">
				{(profile?.name ?? user ?? "You").charAt(0).toUpperCase()}
			</AvatarFallback>
		</UserAvatar>
	);

	return (
		<aside
			className="flex min-h-0 w-72 flex-none flex-col bg-sidebar text-sidebar-foreground max-[760px]:w-full"
			aria-label="Your Bots"
		>
			<div className="flex flex-none items-center px-2.5 pb-2 max-[760px]:pt-3">
				{onClose === undefined ? null : (
					<Button
						variant="ghost"
						size="icon"
						className="mr-1.5 text-muted-foreground"
						aria-label="Close"
						title="Close"
						onClick={onClose}
					>
						<XIcon />
					</Button>
				)}
				<div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-sidebar-accent pr-1 pl-3 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
					<SearchIcon className="size-4 flex-none" />
					<input
						type="search"
						placeholder="Search"
						autoComplete="off"
						aria-label="Search Bots"
						className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-faint"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
					/>
					<Button
						variant="ghost"
						size="icon"
						className="size-7 rounded-full text-muted-foreground hover:bg-selected"
						aria-label="New Bot"
						title="New Bot"
						onClick={onHire}
					>
						<PlusIcon />
					</Button>
				</div>
			</div>
			{needle === "" ? (
				<div className="pb-2">
					{groups.hq ? <div className="flex justify-center px-2.5">{tile(groups.hq)}</div> : null}
					{groups.pinned.length > 0 ? (
						<>
							<div className="px-2.5">{head("Pinned")}</div>
							<div className="-my-4 flex snap-x snap-proximity gap-0.5 overflow-x-auto px-2.5 py-4 [scrollbar-width:none] [mask-image:linear-gradient(90deg,#000_calc(100%-36px),transparent)]">
								{groups.pinned.map(tile)}
							</div>
						</>
					) : null}
				</div>
			) : null}

			<ScrollArea className="min-h-0 flex-1">
				<nav className="flex flex-col gap-0.5 px-2.5 pt-1 pb-2">
					{rows.length === 0 ? (
						<p className="m-0 p-2.5 text-sm text-faint">No Bots match.</p>
					) : (
						<>
							{needle === "" ? null : (
								<>
									{groups.hq ? row(groups.hq) : null}
									{groups.pinned.map(row)}
								</>
							)}
							{groups.sections.map(([name, bots]) => (
								<div key={`section:${name}`}>
									{head(name)}
									{bots.map(row)}
								</div>
							))}
							{groups.grouping && groups.rest.length > 0 ? head("Bots") : null}
							{groups.rest.map(row)}
							{groups.hidden.length > 0 ? (
								<>
									<Button
										variant="ghost"
										className="mt-1.5 h-auto w-full justify-start gap-1.5 px-2 py-2 text-sm font-normal text-faint hover:text-muted-foreground"
										onClick={() => setShowHidden((value) => !value)}
									>
										<EyeOffIcon className="size-3" />
										{showHidden ? "Hide hidden Bots" : `Hidden (${groups.hidden.length})`}
									</Button>
									{showHidden ? groups.hidden.map(row) : null}
								</>
							) : null}
						</>
					)}
				</nav>
			</ScrollArea>

			{notice ? (
				<p
					className="mx-2.5 mt-0 mb-1.5 rounded-lg border border-input bg-card px-2 py-1.5 text-sm text-muted-foreground"
					role="status"
				>
					{notice}
				</p>
			) : null}

			<div className="relative flex flex-col gap-1 px-2.5 pt-1.5">
				<HealthNote health={health} members={members} />
				<UpdateNote />
				<InstallNote />
			</div>
			<div className="flex flex-none items-center px-2.5 pt-1 max-[760px]:pb-4">
				<DropdownMenu>
					<DropdownMenuTrigger
						render={
							<Button
								variant="ghost"
								className="h-12 min-w-0 flex-1 justify-start gap-2 rounded-xl px-2 hover:bg-sidebar-accent data-popup-open:bg-sidebar-accent"
								aria-label="Your account"
							/>
						}
					>
						{avatar("size-8")}
						<span className="flex min-w-0 flex-1 flex-col text-left">
							<span className="truncate text-sm font-medium">{meName}</span>
							<span className="truncate text-sm font-normal text-muted-foreground">
								{workspaceName}
							</span>
						</span>
						<ChevronsUpDownIcon className="text-muted-foreground" />
					</DropdownMenuTrigger>
					<DropdownMenuContent side="top" align="start" sideOffset={8}>
						<div className="mb-1 flex flex-col items-center gap-2 rounded-lg bg-secondary p-3 text-center">
							{avatar("size-10")}
							<span className="flex max-w-full min-w-0 flex-col">
								<span className="truncate text-sm font-medium">{meName}</span>
								<span className="truncate text-sm text-muted-foreground">{workspaceName}</span>
							</span>
						</div>
						<DropdownMenuGroup>
							<DropdownMenuItem onClick={onSettings}>
								<SettingsIcon />
								Settings
							</DropdownMenuItem>
							<DropdownMenuItem onClick={onConnectors}>
								<BlocksIcon />
								{connected ? "Apps" : "Connect apps"}
							</DropdownMenuItem>
							<DropdownMenuItem onClick={onMemory}>
								<BrainIcon />
								Memory
							</DropdownMenuItem>
							<DropdownMenuItem onClick={onUsage}>
								<ChartColumnIcon />
								Usage
							</DropdownMenuItem>
						</DropdownMenuGroup>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							<DropdownMenuItem
								disabled={profile?.source === "vercel" || profile?.source === "header"}
								title={
									profile?.source === "vercel"
										? "Signed in with Vercel"
										: profile?.source === "header"
											? "Named by the caller"
											: undefined
								}
								onClick={changeName}
							>
								<PencilIcon />
								{meName === "You" ? "Set your name" : "Change your name"}
							</DropdownMenuItem>
							<DropdownMenuSub>
								<DropdownMenuSubTrigger>
									<SunMoonIcon />
									Theme
								</DropdownMenuSubTrigger>
								<DropdownMenuSubContent className="w-40">
									<DropdownMenuRadioGroup
										value={themePreference}
										onValueChange={changeThemePreference}
									>
										<DropdownMenuRadioItem value="system">
											<MonitorIcon />
											System
										</DropdownMenuRadioItem>
										<DropdownMenuRadioItem value="light">
											<SunIcon />
											Light
										</DropdownMenuRadioItem>
										<DropdownMenuRadioItem value="dark">
											<MoonIcon />
											Dark
										</DropdownMenuRadioItem>
									</DropdownMenuRadioGroup>
								</DropdownMenuSubContent>
							</DropdownMenuSub>
						</DropdownMenuGroup>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							variant="destructive"
							onClick={() => signOut.current?.requestSubmit()}
						>
							<LogOutIcon />
							Sign out
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
				<form ref={signOut} method="post" action="/bot/v1/session/end" hidden />
			</div>

			<PromptDialog prompt={prompt} onClose={() => setPrompt(null)} />
		</aside>
	);
}

/**
 * The parts a row's menu is built from. The ⋯ button opens a dropdown and a
 * right-click a context menu; both list the same items.
 */
interface MenuKit {
	readonly Item: ComponentType<{
		onClick?: () => void;
		disabled?: boolean;
		variant?: "default" | "destructive";
		children: ReactNode;
	}>;
	readonly Separator: ComponentType;
	readonly Group: ComponentType<{ children: ReactNode }>;
	readonly Label: ComponentType<{ children: ReactNode }>;
	readonly Sub: ComponentType<{ children: ReactNode }>;
	readonly SubTrigger: ComponentType<{ children: ReactNode }>;
	readonly SubContent: ComponentType<{ className?: string; children: ReactNode }>;
}

const DROPDOWN_KIT: MenuKit = {
	Item: DropdownMenuItem,
	Separator: DropdownMenuSeparator,
	Group: DropdownMenuGroup,
	Label: DropdownMenuLabel,
	Sub: DropdownMenuSub,
	SubTrigger: DropdownMenuSubTrigger,
	SubContent: DropdownMenuSubContent,
};

const CONTEXT_KIT: MenuKit = {
	Item: ContextMenuItem,
	Separator: ContextMenuSeparator,
	Group: ContextMenuGroup,
	Label: ContextMenuLabel,
	Sub: ContextMenuSub,
	SubTrigger: ContextMenuSubTrigger,
	SubContent: ContextMenuSubContent,
};

type RowActions = {
	pin: (member: Member) => void;
	moveToSection: (member: Member, section: string | null) => void;
	newSection: (member: Member) => void;
	markUnread: (member: Member) => void;
	rename: (member: Member) => void;
	editProfile: (member: Member) => void;
	duplicate: (member: Member) => void;
	clearChat: (member: Member) => void;
	copyId: (member: Member) => void;
	hide: (member: Member) => void;
	remove: (member: Member) => void;
};

/** The row menu: what you can do to a Bot without opening its thread. */
function RowMenuItems({
	kit,
	member,
	sections,
	isUnread,
	actions,
}: {
	kit: MenuKit;
	member: Member;
	sections: readonly string[];
	isUnread: boolean;
	actions: RowActions;
}) {
	const bot = member.kind === "bot";
	const others = sections.filter((name) => name !== member.section);
	return (
		<>
			<kit.Group>
				{bot ? (
					<kit.Item onClick={() => actions.pin(member)}>
						<PinIcon />
						{member.pinned ? "Unpin" : "Pin"}
					</kit.Item>
				) : null}
				{bot ? (
					<kit.Sub>
						<kit.SubTrigger>
							<FolderIcon />
							{others.length > 0 || member.section !== null
								? "Move to section"
								: "Move to new section"}
						</kit.SubTrigger>
						<kit.SubContent className="w-auto min-w-48">
							<kit.Group>
								{others.length > 0 ? <kit.Label>Move to</kit.Label> : null}
								{others.map((name) => (
									<kit.Item key={name} onClick={() => actions.moveToSection(member, name)}>
										<FolderIcon />
										{name}
									</kit.Item>
								))}
								<kit.Item onClick={() => actions.newSection(member)}>
									<FolderPlusIcon />
									New section…
								</kit.Item>
								{member.section ? (
									<kit.Item onClick={() => actions.moveToSection(member, null)}>
										<FolderMinusIcon />
										{`Remove from ${member.section}`}
									</kit.Item>
								) : null}
							</kit.Group>
						</kit.SubContent>
					</kit.Sub>
				) : null}
				<kit.Item onClick={() => actions.markUnread(member)}>
					{isUnread ? <MailOpenIcon /> : <MailIcon />}
					{isUnread ? "Mark as read" : "Mark as unread"}
				</kit.Item>
				<kit.Item onClick={() => actions.clearChat(member)}>
					<EraserIcon />
					Clear chat
				</kit.Item>
			</kit.Group>
			{bot ? (
				<>
					<kit.Separator />
					<kit.Group>
						<kit.Item onClick={() => actions.rename(member)}>
							<PencilIcon />
							Rename Bot
						</kit.Item>
						<kit.Item onClick={() => actions.editProfile(member)}>
							<UserIcon />
							Edit profile
						</kit.Item>
						<kit.Item onClick={() => actions.duplicate(member)}>
							<CopyIcon />
							Duplicate
						</kit.Item>
					</kit.Group>
				</>
			) : null}
			<kit.Separator />
			<kit.Item onClick={() => actions.copyId(member)}>
				<CopyIcon />
				Copy conversation ID
			</kit.Item>
			{bot ? (
				<>
					<kit.Separator />
					<kit.Group>
						<kit.Item onClick={() => actions.hide(member)}>
							<EyeOffIcon />
							{member.hidden ? "Show in sidebar" : "Hide from sidebar"}
						</kit.Item>
						<kit.Item variant="destructive" onClick={() => actions.remove(member)}>
							<Trash2Icon />
							Delete
						</kit.Item>
					</kit.Group>
				</>
			) : null}
		</>
	);
}

/**
 * A line in the footer when work that should be moving is not: a job past its
 * start time with nothing holding it, or a run whose worker stopped. The
 * watchdog picks both up on its next pass; this says so before then.
 */
function HealthNote({
	health,
	members,
}: {
	health: Board["health"] | undefined;
	members: readonly Member[];
}) {
	if (health === undefined) return null;
	const count = health.overdue.length + health.staleRuns.length;
	if (count === 0) return null;
	const name = (botId: string) => members.find((member) => member.id === botId)?.name ?? botId;
	const lines = [
		...health.overdue.map(
			(job) => `${name(job.botId)}: "${job.title}" is ${job.lateMinutes} min overdue`,
		),
		...health.staleRuns.map((job) => `${name(job.botId)}: "${job.title}" stopped mid-run`),
	];
	return (
		<div
			className="flex w-full cursor-default items-center gap-2 rounded-lg px-2 py-2 text-sm text-warning"
			title={`${lines.join("\n")}\nThe watchdog retries these on its next pass.`}
		>
			<TriangleAlertIcon className="size-4 flex-none" />
			{count === 1 ? "1 job is stuck" : `${count} jobs are stuck`}
		</div>
	);
}

/**
 * A line in the footer when the original EVE Bot is newer than this one. A
 * deployment made with the Vercel button is a copy of the repository and
 * learns about releases only by asking; the answer is cached on the server.
 * With a GitHub token in Settings, its owner updates from here: the line
 * follows the copy's sync run, then the deploy, until the new version answers.
 */
type UpdateReport = {
	latest: string;
	version: string;
	howToUpdate: string;
	runsItself: boolean;
	canUpdate: boolean;
};
type UpdateStage =
	| { step: "idle" }
	| { step: "starting" }
	| { step: "syncing"; since: number }
	| { step: "deploying" }
	| { step: "done" }
	| { step: "failed"; error: string; url: string | null };

const UPDATE_POLL_MS = 10_000;

function UpdateNote() {
	const [update, setUpdate] = useState<UpdateReport | null>(null);
	const [stage, setStage] = useState<UpdateStage>({ step: "idle" });
	useEffect(() => {
		let cancelled = false;
		void (async () => {
			try {
				const response = await api("/bot/v1/version");
				const body: unknown = await response.json().catch(() => null);
				if (
					!cancelled &&
					response.ok &&
					typeof body === "object" &&
					body !== null &&
					(body as { updateAvailable?: unknown }).updateAvailable === true &&
					typeof (body as { latest?: unknown }).latest === "string"
				) {
					const report = body as {
						latest: string;
						version: string;
						howToUpdate: string;
						runsItself?: boolean;
						canUpdate?: boolean;
					};
					setUpdate({
						latest: report.latest,
						version: report.version,
						howToUpdate: report.howToUpdate,
						runsItself: report.runsItself === true,
						canUpdate: report.canUpdate === true,
					});
				}
			} catch {
				// No note is the right answer when the check cannot run.
			}
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	// Follows the copy's sync run, then waits for the deploy to answer with the new version.
	useEffect(() => {
		if (update === null || (stage.step !== "syncing" && stage.step !== "deploying")) return;
		const timer = setInterval(async () => {
			try {
				if (stage.step === "syncing") {
					const response = await api("/bot/v1/update");
					const body = (await response.json().catch(() => null)) as {
						run?: { status: string; conclusion: string | null; url: string; at: string } | null;
						error?: string;
					} | null;
					if (!response.ok)
						return setStage({
							step: "failed",
							error: body?.error ?? "Could not follow the update.",
							url: null,
						});
					const run = body?.run;
					// Only the run started from here (or after it) counts.
					if (
						run == null ||
						Date.parse(run.at) < stage.since - 60_000 ||
						run.status !== "completed"
					)
						return;
					setStage(
						run.conclusion === "success"
							? { step: "deploying" }
							: { step: "failed", error: "The update did not finish.", url: run.url },
					);
				} else {
					const response = await api("/bot/v1/version");
					const body = (await response.json().catch(() => null)) as { version?: string } | null;
					if (body?.version === update.latest) setStage({ step: "done" });
				}
			} catch {
				// Try again on the next tick; a deploy in progress can fail a request or two.
			}
		}, UPDATE_POLL_MS);
		return () => clearInterval(timer);
	}, [stage, update]);

	async function start() {
		setStage({ step: "starting" });
		try {
			const response = await api("/bot/v1/update", { method: "POST" });
			const body = (await response.json().catch(() => null)) as { error?: string } | null;
			setStage(
				response.ok
					? { step: "syncing", since: Date.now() }
					: { step: "failed", error: body?.error ?? "Could not start the update.", url: null },
			);
		} catch (caught) {
			if (!(caught instanceof SignedOutError))
				setStage({ step: "failed", error: "Could not start the update.", url: null });
		}
	}

	if (update === null) return null;
	const row =
		"flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-brand no-underline hover:bg-sidebar-accent";
	const icon = <ArrowUpIcon className="size-4 flex-none" />;

	if (!update.canUpdate) {
		return (
			<a
				className={row}
				href={update.howToUpdate}
				target="_blank"
				rel="noopener noreferrer"
				title={
					update.runsItself
						? `You run ${update.version}; ${update.latest} is out. Opens your repository's sync workflow: press "Run workflow" and Vercel redeploys. To update from here instead, add a GitHub token in Settings (Updates).`
						: `You run ${update.version}; ${update.latest} is out. How to update.`
				}
			>
				{icon}
				{update.runsItself ? `Update now to ${update.latest}` : `Update to ${update.latest}`}
			</a>
		);
	}

	if (stage.step === "failed") {
		// Pressing it tries again (a token fixed in Settings needs nothing more); the run on GitHub, if any, is a link beside it.
		return (
			<div className="flex w-full flex-col">
				<div className="flex w-full items-center gap-1">
					<button
						type="button"
						className={cn(row, "min-w-0 flex-1 cursor-pointer text-destructive")}
						title="Try the update again"
						onClick={() => void start()}
					>
						<TriangleAlertIcon className="size-4 flex-none" />
						<span className="min-w-0 truncate">Update failed · Try again</span>
					</button>
					{stage.url ? (
						<a
							className="flex-none px-1 text-sm text-faint hover:text-foreground"
							href={stage.url}
							target="_blank"
							rel="noopener noreferrer"
							title="The run on GitHub"
						>
							Why?
						</a>
					) : null}
				</div>
				<p className="m-0 px-2 pb-1 text-sm leading-snug text-faint">{stage.error}</p>
			</div>
		);
	}
	if (stage.step === "done") {
		return (
			<button
				type="button"
				className={cn(row, "cursor-pointer")}
				onClick={() => window.location.reload()}
				title={`${update.latest} is live. Reload to use it.`}
			>
				{icon}
				Updated to {update.latest} · Reload
			</button>
		);
	}
	const busy = stage.step !== "idle";
	const label =
		stage.step === "starting"
			? "Starting the update…"
			: stage.step === "syncing"
				? `Updating to ${update.latest}…`
				: stage.step === "deploying"
					? `Deploying ${update.latest}…`
					: `Update now to ${update.latest}`;
	return (
		<button
			type="button"
			className={cn(row, "cursor-pointer disabled:cursor-default")}
			disabled={busy}
			title={
				busy
					? "Your repository merges the release and Vercel deploys it; this takes a few minutes."
					: `You run ${update.version}; ${update.latest} is out. Updates this deployment.`
			}
			onClick={() => void start()}
		>
			{icon}
			{label}
		</button>
	);
}
