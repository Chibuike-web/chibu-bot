"use client";

import { Drawer } from "@base-ui/react/drawer";
import { XIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

import { Avatar } from "./avatar";
import { ChatPane } from "./chat";
import { ComputerView } from "./computer/computer-view";
import { PRESENCE_LABEL } from "./format";
import { HireDialog } from "./hire-dialog";
import { MemoryPage } from "./memory-page";
import { DetailsPanel, useProfileEditor } from "./panel";
import { PanelFrame } from "./panel-frame";
import { ConnectorsPage } from "./connectors-page";
import { Sidebar } from "./sidebar";
import { UsagePage } from "./usage-page";
import { ModelsPage } from "./models-page";
import { readSaved, save, useSaved } from "./saved";
import { SettingsPage } from "./settings-page";
import type { Hover, Member } from "./types";
import { useBoard } from "./use-board";

const HQ_ID = "hq";

function savedIds(json: string): Set<string> {
	try {
		const saved: unknown = JSON.parse(json);
		return new Set(
			Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [],
		);
	} catch {
		return new Set();
	}
}

/**
 * Whose thread the team's computer opens from. The screen is the same for
 * everyone; in a Bot's own thread it is that Bot's, and from HQ's desk it is the
 * member asking you to take over, then the Bot at work, or HQ's own view when
 * nobody is.
 */
function computerFor(member: Member, members: readonly Member[]): Member {
	if (member.kind === "bot") return member;
	const bots = members.filter((entry) => entry.kind === "bot");
	const asking = bots.find((bot) => bot.computer.handover !== null);
	if (asking !== undefined) return asking;
	if (member.computer.handover !== null) return member;
	return (
		bots.find((bot) => bot.computer.active && bot.presence === "waiting") ??
		bots.find((bot) => bot.computer.active) ??
		bots.find((bot) => bot.presence === "waiting") ??
		member
	);
}

type Page = "usage" | "memory" | "connectors" | "models" | "settings";

/**
 * Usage, Memory, Models, Settings and Connectors open in a dialog over the
 * console rather than as pages of their own, so a click on the dimmed
 * console, or Escape, is the way back.
 */
function PageDialog({
	label,
	open,
	onClose,
	children,
}: {
	label: string;
	open: boolean;
	onClose: () => void;
	children: ReactNode;
}) {
	return (
		<Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
			<DialogContent
				showCloseButton={false}
				className="h-[min(1080px,calc(100dvh-2rem))] w-[min(1280px,calc(100%-2rem))] bg-background text-foreground shadow-dialog sm:max-w-none"
			>
				<DialogTitle className="sr-only">{label}</DialogTitle>
				{children}
			</DialogContent>
		</Dialog>
	);
}

/** Which full-page screen the address bar names, if any, and the item within it. */
function pageInHash(): { readonly page: Page; readonly item: string | null } | null {
	const [page, ...rest] = window.location.hash.replace(/^#/, "").split("/");
	if (
		page !== "usage" &&
		page !== "memory" &&
		page !== "connectors" &&
		page !== "models" &&
		page !== "settings"
	)
		return null;
	return { page, item: rest.length === 0 ? null : decodeURIComponent(rest.join("/")) };
}

export function Console() {
	const { board, online, refresh } = useBoard();
	const selectedId = useSaved("bot.selected", HQ_ID);
	useEffect(() => {
		const url = new URL(window.location.href);
		const thread = url.searchParams.get("thread");
		if (thread === null) return;
		save("bot.selected", thread);
		url.searchParams.delete("thread");
		window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
	}, []);
	const isTablet = useMediaQuery("(width < 64rem)");
	const isMobile = useMediaQuery("(width < 40rem)");
	const sidebarOpen = useSaved("bot.sidebar", "open") === "open";
	const savedPanelOpen = useSaved("bot.panel", "open") === "open";
	const [tabletPanelOpen, setTabletPanelOpen] = useState(false);
	const [panelOpenings, setPanelOpenings] = useState(0);
	const panelOpen = isTablet ? tabletPanelOpen : savedPanelOpen;
	const [rosterChoice, setRosterOpen] = useState<boolean | null>(null);
	const rosterOpen = rosterChoice ?? isMobile;
	const [computer, setComputer] = useState<{ botId: string; requestId: string | null } | null>(
		null,
	);
	const [hiring, setHiring] = useState(false);
	const [page, setPage] = useState<{ readonly page: Page; readonly item: string | null } | null>(
		null,
	);
	const [hover, setHover] = useState<Hover | null>(null);
	const [resizing, setResizing] = useState(false);
	const unreadJson = useSaved("bot.unread", "[]");
	const unread = useMemo(() => savedIds(unreadJson), [unreadJson]);
	const markUnread = (id: string, flag: boolean) => {
		const next = savedIds(readSaved("bot.unread") ?? "[]");
		if (next.has(id) === flag) return;
		if (flag) next.add(id);
		else next.delete(id);
		save("bot.unread", JSON.stringify([...next]));
	};
	const profileEditor = useProfileEditor();
	useEffect(() => {
		markUnread(selectedId, false);
	}, [selectedId]);

	const members = board?.members ?? [];
	const member =
		members.find((entry) => entry.id === selectedId) ?? members.find((entry) => entry.id === HQ_ID);
	const computerMember =
		computer === null ? undefined : members.find((entry) => entry.id === computer.botId);

	const select = (id: string) => {
		save("bot.selected", id);
		setComputer(null);
		setHover(null);
		setRosterOpen(false);
		profileEditor.setEditingId(null);
	};

	const showPanel = (open: boolean) => {
		if (open && !panelOpen) setPanelOpenings((count) => count + 1);
		if (!open) profileEditor.setEditingId(null);
		if (isTablet) setTabletPanelOpen(open);
		else save("bot.panel", open ? "open" : "closed");
	};

	const openPage = (next: Page) => {
		setPage({ page: next, item: null });
		if (window.location.hash !== `#${next}`) window.history.pushState(null, "", `#${next}`);
	};
	const closePage = () => {
		setPage(null);
		if (pageInHash() !== null) window.history.pushState(null, "", window.location.pathname);
	};
	useEffect(() => {
		const onHash = () => setPage(pageInHash());
		onHash();
		window.addEventListener("hashchange", onHash);
		return () => window.removeEventListener("hashchange", onHash);
	}, []);

	const pending = members.reduce((count, entry) => count + entry.pending, 0);
	// HQ's desk shows any Bot's request too, so HQ is the one asking only when no Bot is.
	const asking = members.filter((entry) => entry.computer.handover !== null);
	const askingBots = asking.filter((entry) => entry.kind === "bot");
	const needed = askingBots.length > 0 ? askingBots : asking;
	// Banners a person closed, by the request they were for: a later handover shows again.
	const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
	const banners = needed.filter(
		(entry) => !dismissed.has(entry.computer.handover?.requestId ?? ""),
	);
	const dismiss = (requestId: string) => {
		setDismissed((current) => new Set(current).add(requestId));
	};
	useEffect(() => {
		const first = needed[0];
		document.title =
			first !== undefined
				? `(${needed.length}) ${first.name} needs you`
				: pending > 0
					? `(${pending}) Bot`
					: "Bot";
	}, [pending, needed]);

	const reconnecting = online ? null : (
		<div className="fixed bottom-[calc(3.75rem+max(1rem,env(safe-area-inset-bottom)))] left-1/2 z-40 -translate-x-1/2 rounded-full border border-input bg-card px-3 py-1.5 text-sm text-muted-foreground shadow-float">
			Reconnecting…
		</div>
	);

	if (board === null || member === undefined) return reconnecting;

	const details = (
		<DetailsPanel
			key={`${member.id}:${panelOpenings}`}
			member={member}
			members={members}
			activity={board.activity}
			user={board.user}
			onClose={() => showPanel(false)}
			onSelect={(id) => {
				select(id);
				if (isTablet) showPanel(false);
			}}
			onTakeover={() => {
				setComputer({ botId: computerFor(member, members).id, requestId: null });
				if (isTablet) showPanel(false);
			}}
			onChanged={refresh}
			onHover={setHover}
			profileEditor={profileEditor}
		/>
	);

	const computerView =
		computer !== null && computerMember !== undefined ? (
			<ComputerView
				member={computerMember}
				user={board.user}
				requestId={computer.requestId}
				dock={isTablet ? "top" : "side"}
				onClose={() => setComputer(null)}
			/>
		) : null;

	const sidebar = (
		<Sidebar
			members={members}
			selectedId={member.id}
			user={board.user}
			profile={board.profile}
			workspaceId={board.workspaceId}
			health={board.health}
			onSelect={select}
			onHire={() => setHiring(true)}
			onConnectors={() => openPage("connectors")}
			onMemory={() => openPage("memory")}
			onUsage={() => openPage("usage")}
			onSettings={() => openPage("settings")}
			onHover={setHover}
			onComputer={(id) => setComputer({ botId: id, requestId: null })}
			unread={unread}
			onUnread={markUnread}
			onChanged={refresh}
			onClose={isMobile ? () => setRosterOpen(false) : undefined}
			onEditProfile={(id) => {
				select(id);
				showPanel(true);
				profileEditor.edit(id);
			}}
		/>
	);

	return (
		<>
			<div
				className={cn(
					"app grid h-dvh overflow-hidden bg-ground text-sm leading-normal text-foreground antialiased",
					"transition-[grid-template-columns] duration-240 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
					"grid-cols-[minmax(0,1fr)]",
					sidebarOpen
						? "sm:grid-cols-[300px_minmax(0,1fr)_auto]"
						: "sm:grid-cols-[0px_minmax(0,1fr)_auto]",
					"data-[resizing]:cursor-col-resize data-[resizing]:select-none",
				)}
				data-panel={panelOpen ? "open" : "closed"}
				data-resizing={resizing ? "" : undefined}
			>
				{isMobile ? null : (
					<div
						className={cn(
							"flex min-h-0 min-w-0 justify-end overflow-hidden transition-[visibility] duration-240",
							!sidebarOpen && "invisible",
						)}
					>
						{sidebar}
					</div>
				)}
				<ChatPane
					key={member.room}
					member={member}
					members={members}
					activity={board.activity}
					user={board.user}
					onBack={() => setRosterOpen(true)}
					sidebarOpen={sidebarOpen}
					onToggleSidebar={() => save("bot.sidebar", sidebarOpen ? "closed" : "open")}
					panelOpen={panelOpen}
					onPanelOpenChange={showPanel}
					details={isTablet && !isMobile ? details : null}
					onOpenComputer={(requestId) =>
						setComputer({ botId: computerFor(member, members).id, requestId })
					}
					onSelect={select}
					computer={isTablet ? computerView : null}
					computerError={board.computer.error}
					onChanged={refresh}
					onHover={setHover}
				/>
				{isTablet && !isMobile ? null : (
					<PanelFrame
						mode={isMobile ? "screen" : "side"}
						open={panelOpen}
						onOpenChange={showPanel}
						onResizing={setResizing}
						computer={computerView}
					>
						{details}
					</PanelFrame>
				)}
			</div>

			{isMobile ? (
				<Drawer.Root open={rosterOpen} onOpenChange={setRosterOpen} swipeDirection="left">
					<Drawer.Portal>
						<Drawer.Backdrop className="fixed inset-0 z-50 bg-black/30 opacity-[calc(1_-_var(--drawer-swipe-progress))] transition-opacity duration-240 data-ending-style:opacity-0 data-starting-style:opacity-0" />
						<Drawer.Viewport className="fixed inset-0 z-50 flex touch-none">
							<Drawer.Popup
								aria-label="Your Bots"
								className="flex h-full w-full translate-x-(--drawer-swipe-movement-x) touch-none overflow-hidden outline-none transition-transform duration-240 ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:-translate-x-full data-starting-style:-translate-x-full data-swiping:select-none data-swiping:duration-0"
							>
								<div className="flex min-w-0 flex-1 touch-auto">{sidebar}</div>
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</Drawer.Root>
			) : null}

			{banners.length > 0 && computer === null ? (
				<div
					className="fixed top-[calc(0.625rem+env(safe-area-inset-top))] left-1/2 z-45 flex w-[min(94vw,520px)] -translate-x-1/2 flex-col gap-1.5"
					role="status"
				>
					{banners.slice(0, 3).map((bot) => (
						<div
							key={bot.id}
							className="flex items-center gap-2.5 rounded-xl border border-input bg-card py-2 pr-2 pl-3 text-sm text-card-foreground shadow-float"
						>
							<Avatar member={bot} size={20} />
							<span className="flex min-w-0 flex-1 flex-col">
								<b className="font-medium">{`${bot.name} needs you`}</b>
								{bot.computer.handover ? (
									<span className="truncate text-sm text-faint">
										{bot.computer.handover.reason}
									</span>
								) : null}
							</span>
							<Button size="sm" onClick={() => setComputer({ botId: bot.id, requestId: null })}>
								Open computer
							</Button>
							<Button
								variant="ghost"
								size="icon-xs"
								className="-ml-0.5 text-muted-foreground"
								aria-label="Dismiss"
								title={`Dismiss. ${bot.name} keeps waiting; open the computer from its chat.`}
								onClick={() => {
									if (bot.computer.handover !== null) dismiss(bot.computer.handover.requestId);
								}}
							>
								<XIcon />
							</Button>
						</div>
					))}
				</div>
			) : null}

			<PageDialog
				open={page !== null}
				onClose={closePage}
				label={
					page?.page === "usage"
						? "Usage"
						: page?.page === "memory"
							? "Memory"
							: page?.page === "models"
								? "Models"
								: page?.page === "settings"
									? "Settings"
									: "Connectors"
				}
			>
				{page?.page === "usage" ? <UsagePage onClose={closePage} members={members} /> : null}
				{page?.page === "memory" ? <MemoryPage onClose={closePage} members={members} /> : null}
				{page?.page === "models" ? <ModelsPage onClose={closePage} /> : null}
				{page?.page === "settings" ? (
					<SettingsPage
						key={page.item}
						initialArea={page.item}
						exportable={board.exportable === true}
						onClose={closePage}
					/>
				) : null}
				{page?.page === "connectors" ? (
					<ConnectorsPage initialId={page.item} onClose={closePage} />
				) : null}
			</PageDialog>

			<HireDialog
				open={hiring}
				taken={members.map((entry) => entry.name)}
				onClose={() => setHiring(false)}
				onHired={async (id) => {
					await refresh();
					select(id);
				}}
			/>

			{hover ? <HoverCard hover={hover} /> : null}
			{reconnecting}
		</>
	);
}

/** Hover a Bot's face to see what it is doing, without opening anything. */
function HoverCard({ hover }: { hover: Hover }) {
	const { member, rect } = hover;
	return (
		<div
			className="pointer-events-none fixed z-60 max-w-[260px] rounded-lg border border-input bg-popover px-2.5 py-1.5 text-sm text-popover-foreground shadow-float"
			style={{
				left: Math.min(rect.right + 8, window.innerWidth - 268),
				top: Math.max(8, rect.top - 4),
			}}
		>
			<b className="block font-medium">
				{member.name} · {member.status === "paused" ? "Paused" : PRESENCE_LABEL[member.presence]}
			</b>
			<span className="text-muted-foreground">
				{hover.brief ? member.title : (member.action ?? member.title)}
			</span>
		</div>
	);
}
