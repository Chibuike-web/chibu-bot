"use client";

import { Drawer } from "@base-ui/react/drawer";
import { XIcon } from "lucide-react";
import { type ReactNode, use, useCallback, useEffect, useState, type CSSProperties } from "react";
import { browser } from "react-dom";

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
import { DetailsPanel, type PanelView } from "./panel";
import { PANEL_SLIDE_MS, PanelResizer, usePanelWidth } from "./panel-frame";
import { ConnectorsPage } from "./connectors-page";
import { Sidebar } from "./sidebar";
import { UsagePage } from "./usage-page";
import { ModelsPage } from "./models-page";
import { SettingsPage } from "./settings-page";
import type { Hover, Member } from "./types";
import { useBoard } from "./use-board";

const HQ_ID = "hq";
// Keep this array stable across renders, or the Drawer re-snaps the sheet.
const SHEET_SNAP_POINTS = [0.6, 1];

function read(key: string): string | null {
	try {
		return window.localStorage.getItem(key);
	} catch {
		return null;
	}
}

function write(key: string, value: string): void {
	try {
		window.localStorage.setItem(key, value);
	} catch {
		// Private browsing: the choice is simply not remembered.
	}
}

/**
 * Whose thread the team's computer opens from. The screen is the same for
 * everyone; in a Bot's own thread it is that Bot's, and from HQ's desk it is the
 * Bot at work that is waiting on you, or HQ's own view when nobody is.
 */
function computerFor(member: Member, members: readonly Member[]): Member {
	if (member.kind === "bot") return member;
	const bots = members.filter((entry) => entry.kind === "bot");
	return (
		bots.find((bot) => bot.computer.active && bot.presence === "waiting") ??
		bots.find((bot) => bot.computer.active) ??
		bots.find((bot) => bot.presence === "waiting") ??
		member
	);
}

/**
 * Bots on the left, the selected thread in the middle, and the team's computer
 * with that Bot's routines and files on the right.
 */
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
	use(
		browser(
			"The console reads saved choices from localStorage and the window's size, holds live streams open, and shows times in the viewer's timezone.",
		),
	);
	const { board, online, refresh } = useBoard();
	// A notification opens a thread by `?thread=<id>` (see agent/lib/notify.ts); otherwise the last one open.
	const [selectedId, setSelectedId] = useState(
		() =>
			new URLSearchParams(window.location.search).get("thread") ?? read("bot.selected") ?? HQ_ID,
	);
	useEffect(() => {
		const url = new URL(window.location.href);
		if (!url.searchParams.has("thread")) return;
		write("bot.selected", selectedId);
		url.searchParams.delete("thread");
		window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
		// Only the address the console opened with carries one.
	}, []);
	const isTablet = useMediaQuery("(width <= 1080px)");
	const isMobile = useMediaQuery("(width <= 760px)");
	const [sidebarOpen, setSidebarOpen] = useState(() => read("bot.sidebar") !== "closed");
	const showSidebar = useCallback((open: boolean) => {
		setSidebarOpen(open);
		write("bot.sidebar", open ? "open" : "closed");
	}, []);
	const [panelOpen, setPanelOpen] = useState(
		() => window.innerWidth > 1080 && read("bot.panel") !== "closed",
	);
	const [panelView, setPanelViewState] = useState<PanelView>(
		() => (read("bot.tab") as PanelView | null) ?? "activity",
	);
	const setPanelView = useCallback((next: PanelView) => {
		setPanelViewState(next);
		write("bot.tab", next);
	}, []);
	// On a phone the roster is a drawer over the thread.
	const [rosterOpen, setRosterOpen] = useState(() => window.innerWidth <= 760);
	const [computer, setComputer] = useState<{ botId: string; requestId: string | null } | null>(
		null,
	);
	const [hiring, setHiring] = useState(false);
	// Usage, Memory and Connectors are their own screens; the address bar's hash reopens one.
	const [page, setPage] = useState<{ readonly page: Page; readonly item: string | null } | null>(
		() => pageInHash(),
	);
	const [hover, setHover] = useState<Hover | null>(null);
	const panel = usePanelWidth();
	const dock = usePanelWidth("bot.dock-width", 600);
	const [resizing, setResizing] = useState(false);
	// The panel slides closed, so what it shows stays until the slide has finished.
	const [panelMounted, setPanelMounted] = useState(panelOpen);
	// Rooms marked unread from the roster menu, kept in this browser only.
	const [unread, setUnread] = useState<ReadonlySet<string>>(() => {
		try {
			const saved: unknown = JSON.parse(read("bot.unread") ?? "[]");
			return new Set(
				Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [],
			);
		} catch {
			return new Set();
		}
	});
	const markUnread = useCallback((id: string, flag: boolean) => {
		setUnread((current) => {
			if (current.has(id) === flag) return current;
			const next = new Set(current);
			if (flag) next.add(id);
			else next.delete(id);
			write("bot.unread", JSON.stringify([...next]));
			return next;
		});
	}, []);
	const [editingId, setEditingId] = useState<string | null>(null);
	// Opening a room reads it.
	useEffect(() => {
		if (selectedId !== null) markUnread(selectedId, false);
	}, [selectedId, markUnread]);

	const members = board?.members ?? [];
	const member =
		members.find((entry) => entry.id === selectedId) ?? members.find((entry) => entry.id === HQ_ID);
	const computerMember =
		computer === null ? undefined : members.find((entry) => entry.id === computer.botId);

	const select = useCallback((id: string) => {
		setSelectedId(id);
		write("bot.selected", id);
		setComputer(null);
		setHover(null);
		setRosterOpen(false);
	}, []);

	const showPanel = useCallback((open: boolean) => {
		setPanelOpen(open);
		write("bot.panel", open ? "open" : "closed");
	}, []);

	const closeComputer = useCallback(() => setComputer(null), []);

	const openPage = useCallback((next: Page) => {
		setPage({ page: next, item: null });
		if (window.location.hash !== `#${next}`) window.history.pushState(null, "", `#${next}`);
	}, []);
	const closePage = useCallback(() => {
		setPage(null);
		if (pageInHash() !== null) window.history.pushState(null, "", window.location.pathname);
	}, []);
	useEffect(() => {
		const onHash = () => setPage(pageInHash());
		window.addEventListener("hashchange", onHash);
		return () => window.removeEventListener("hashchange", onHash);
	}, []);

	const pending = members.reduce((count, entry) => count + entry.pending, 0);
	const needed = members.filter(
		(entry) => entry.kind === "bot" && entry.computer.handover !== null,
	);
	// Banners a person closed, by the request they were for: a later handover shows again.
	const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
	const banners = needed.filter(
		(entry) => !dismissed.has(entry.computer.handover?.requestId ?? ""),
	);
	const dismiss = useCallback((requestId: string) => {
		setDismissed((current) => new Set(current).add(requestId));
	}, []);
	useEffect(() => {
		const first = needed[0];
		document.title =
			first !== undefined
				? `(${needed.length}) ${first.name} needs you`
				: pending > 0
					? `(${pending}) Bot`
					: "Bot";
	}, [pending, needed]);

	useEffect(() => {
		if (panelOpen) {
			setPanelMounted(true);
			return;
		}
		const timer = window.setTimeout(() => setPanelMounted(false), PANEL_SLIDE_MS);
		return () => window.clearTimeout(timer);
	}, [panelOpen]);

	if (board === null || member === undefined)
		return <div className="h-dvh bg-background" aria-busy="true" />;

	const details = (
		<DetailsPanel
			key={member.id}
			member={member}
			members={members}
			activity={board.activity}
			view={panelView}
			onView={setPanelView}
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
			editing={editingId === member.id}
			onEditing={(editing) => setEditingId(editing ? member.id : null)}
		/>
	);

	const computerView =
		computer !== null && computerMember !== undefined ? (
			<ComputerView
				member={computerMember}
				user={board.user}
				requestId={computer.requestId}
				dock={isTablet ? "top" : "side"}
				onClose={closeComputer}
			/>
		) : null;
	const docked = computerView !== null && !isTablet;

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
			unread={unread}
			onUnread={markUnread}
			onChanged={refresh}
			onClose={isMobile ? () => setRosterOpen(false) : undefined}
			onEditProfile={(id) => {
				select(id);
				showPanel(true);
				setPanelView("profile");
				setEditingId(id);
			}}
		/>
	);

	return (
		<>
			<div
				className={cn(
					"app grid h-dvh overflow-hidden bg-background text-sm leading-normal text-foreground antialiased",
					"transition-[grid-template-columns] duration-240 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
					sidebarOpen
						? "grid-cols-[288px_minmax(0,1fr)_auto]"
						: "grid-cols-[0px_minmax(0,1fr)_auto]",
					"max-[760px]:grid-cols-[minmax(0,1fr)]",
					"data-[resizing]:cursor-col-resize data-[resizing]:select-none",
				)}
				data-panel={panelOpen ? "open" : "closed"}
				data-resizing={resizing ? "" : undefined}
				style={
					{
						"--panel-width": `${docked ? dock.width : panel.width}px`,
					} as CSSProperties
				}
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
					onToggleSidebar={() => showSidebar(!sidebarOpen)}
					panelOpen={panelOpen}
					onTogglePanel={() => showPanel(!panelOpen)}
					onOpenPanel={() => showPanel(true)}
					onOpenComputer={(requestId) =>
						setComputer({ botId: computerFor(member, members).id, requestId })
					}
					computer={isTablet ? computerView : null}
					onHover={setHover}
				/>
				{/* The panel slides by animating its slot's width (grid columns sized in fr do not animate);
            PANEL_SLIDE_MS in panel-frame.tsx matches. The panel keeps its own width and is clipped by the
            slot, so it slides rather than squeezes. Narrower than 1080px it opens in a dialog, and on a phone in a bottom sheet.
            The team's computer docks in this slot in the panel's place. */}
				{isTablet ? null : (
					<div
						className={cn(
							"panel-slot relative min-h-0 min-w-0 overflow-hidden transition-[width] duration-240 ease-[cubic-bezier(0.2,0,0,1)] in-data-[resizing]:transition-none motion-reduce:transition-none",
							panelOpen || docked ? "w-(--panel-width)" : "w-0",
						)}
						inert={!panelOpen && !docked}
					>
						{docked ? (
							<>
								<PanelResizer pane={dock} onResizing={setResizing} />
								{computerView}
							</>
						) : panelOpen || panelMounted ? (
							<>
								<PanelResizer pane={panel} onResizing={setResizing} />
								<div className="absolute inset-y-0 right-0 flex w-(--panel-width) flex-col *:min-h-0 *:flex-1">
									{details}
								</div>
							</>
						) : null}
					</div>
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

			{isMobile ? (
				<Drawer.Root
					open={panelOpen}
					onOpenChange={showPanel}
					swipeDirection="down"
					snapPoints={SHEET_SNAP_POINTS}
				>
					<Drawer.Portal>
						<Drawer.Backdrop className="fixed inset-0 z-50 bg-black/30 opacity-[calc(1_-_0.6_*_var(--drawer-swipe-progress))] transition-opacity duration-240 data-ending-style:opacity-0 data-starting-style:opacity-0" />
						<Drawer.Viewport className="fixed inset-0 z-50 flex touch-none items-end">
							<Drawer.Popup
								aria-label="Details"
								className="relative flex h-[95dvh] w-full translate-y-[calc(var(--drawer-snap-point-offset)_+_var(--drawer-swipe-movement-y))] touch-none flex-col rounded-t-3xl bg-panel pb-[max(0px,calc(var(--drawer-snap-point-offset)_+_var(--drawer-swipe-movement-y)))] shadow-float outline-none transition-transform duration-240 ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:translate-y-full data-ending-style:pb-0 data-starting-style:translate-y-full data-starting-style:pb-0 data-swiping:select-none data-swiping:duration-0"
							>
								<div className="flex h-4 flex-none items-center justify-center" aria-hidden>
									<span className="h-1 w-9 rounded-full bg-selected" />
								</div>
								<div className="relative min-h-0 flex-1 touch-auto">{details}</div>
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</Drawer.Root>
			) : (
				<Dialog open={isTablet && panelOpen} onOpenChange={showPanel}>
					<DialogContent
						showCloseButton={false}
						className="h-[min(760px,calc(100dvh-2rem))] w-[min(550px,calc(100%-2rem))] shadow-float sm:max-w-none"
					>
						<DialogTitle className="sr-only">Details</DialogTitle>
						{details}
					</DialogContent>
				</Dialog>
			)}

			{banners.length > 0 && computer === null ? (
				<div
					className="fixed top-2.5 left-1/2 z-45 flex w-[min(94vw,520px)] -translate-x-1/2 flex-col gap-1.5"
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
								title="Dismiss. The Bot keeps waiting; open its computer from the roster."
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
			{online ? null : (
				<div className="fixed bottom-[76px] left-1/2 z-40 -translate-x-1/2 rounded-full border border-input bg-card px-3 py-1.5 text-sm text-muted-foreground shadow-float">
					Reconnecting…
				</div>
			)}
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
			<span className="text-muted-foreground">{member.action ?? member.title}</span>
		</div>
	);
}
