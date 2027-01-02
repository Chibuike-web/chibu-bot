"use client";

import { XIcon } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

import { Avatar } from "./avatar";
import { ComputerView } from "./computer/computer-view";
import { PRESENCE_LABEL } from "./format";
import { HireDialog } from "./hire-dialog";
import { type MemoryHandle, MemoryPage } from "./memory-page";
import { useProfileEditor } from "./panel";
import { PhoneDrawer } from "./phone-drawer";
import { usePanelWidth } from "./panel-frame";
import { ConnectorsPage } from "./connectors-page";
import { UsagePage } from "./usage-page";
import { ModelsPage } from "./models-page";
import { readSaved, save, useSaved } from "./saved";
import { SettingsPage } from "./settings-page";
import { ConsoleContext, type Page } from "./console-context";
import type { Hover } from "./types";
import { threadUrl } from "../../agent/lib/thread-url";
import { useBoard } from "./use-board";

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
 * Usage, Memory, Models, Settings and Connectors open in a dialog over the
 * console rather than as pages of their own, so a click on the dimmed
 * console, or Escape, is the way back. On a phone they are drawers.
 */
function PageDialog({
	label,
	open,
	isDrawer,
	onClose,
	children,
}: {
	label: string;
	open: boolean;
	isDrawer: boolean;
	onClose: () => void;
	children: ReactNode;
}) {
	return (
		<>
			<PhoneDrawer
				label={label}
				open={open && isDrawer}
				onClose={onClose}
				className="h-dvh bg-background"
			>
				{children}
			</PhoneDrawer>
			<Dialog open={open && !isDrawer} onOpenChange={(next) => (next ? undefined : onClose())}>
				<DialogContent
					showCloseButton={false}
					className="h-[min(1080px,calc(100dvh-2rem))] w-[min(1280px,calc(100%-2rem))] bg-background text-foreground shadow-dialog sm:max-w-none"
				>
					<DialogTitle className="sr-only">{label}</DialogTitle>
					{children}
				</DialogContent>
			</Dialog>
		</>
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

export function Console({ children }: { children: ReactNode }) {
	const { board, online, refresh } = useBoard();
	const members = board?.members ?? [];
	const router = useRouter();
	const { bot } = useParams<{ bot?: string }>();
	const isTablet = useMediaQuery("(width < 64rem)");
	const isMobile = useMediaQuery("(width < 40rem)");
	const sidebarOpen = useSaved("bot.sidebar", "open") === "open";
	const savedPanelOpen = useSaved("bot.panel", "open") === "open";
	const [tabletPanelOpen, setTabletPanelOpen] = useState(false);
	const [panelOpenings, setPanelOpenings] = useState(0);
	const { width: panelWidth } = usePanelWidth();
	const panelOpen = isTablet ? tabletPanelOpen : savedPanelOpen;
	const [rosterChoice, setRosterOpen] = useState<boolean | null>(null);
	const [computer, setComputer] = useState<{ botId: string; requestId: string | null } | null>(
		null,
	);
	const [hiring, setHiring] = useState(false);
	const [page, setPage] = useState<{ readonly page: Page; readonly item: string | null } | null>(
		null,
	);
	// The page stays drawn while its dialog closes, and a turned phone keeps what was typed in it.
	const [shownPage, setShownPage] = useState(page);
	const [isPageDrawer, setIsPageDrawer] = useState(false);
	if (page !== null && page !== shownPage) {
		setShownPage(page);
		setIsPageDrawer(isMobile);
	}
	const dialogOpen = page !== null || hiring || computer !== null || (isMobile && panelOpen);
	const rosterOpen = !dialogOpen && (rosterChoice ?? (isMobile && bot === undefined));
	const memoryPage = useRef<MemoryHandle>(null);
	const [hover, setHover] = useState<Hover | null>(null);
	const [resizing, setResizing] = useState(false);
	const unreadKey =
		board?.profile?.source === "account" ? "bot.unread." + board.workspaceId : "bot.unread";
	const unreadJson = useSaved(unreadKey, "[]");
	const unread = useMemo(() => savedIds(unreadJson), [unreadJson]);
	const markUnread = (id: string, flag: boolean) => {
		const next = savedIds(readSaved(unreadKey) ?? "[]");
		if (next.has(id) === flag) return;
		if (flag) next.add(id);
		else next.delete(id);
		save(unreadKey, JSON.stringify([...next]));
	};
	const profileEditor = useProfileEditor();
	// Notifications link to /bot?thread=<id> so they survive a rename: do not remove.
	const loaded = board !== null;
	useEffect(() => {
		const url = new URL(window.location.href);
		const id = url.searchParams.get("thread");
		if (id === null || !loaded) return;
		url.searchParams.delete("thread");
		const name = members.find((entry) => entry.id === id)?.name ?? null;
		router.replace(threadUrl(name) + url.search + url.hash, { scroll: false });
	}, [loaded, router]);

	const computerMember =
		computer === null ? undefined : members.find((entry) => entry.id === computer.botId);

	const closeThreadOverlays = () => {
		setComputer(null);
		setHover(null);
		setRosterOpen(false);
		profileEditor.setEditingId(null);
	};

	// Called by the visible thread only; a rename keeps the id, so overlays stay open.
	const activeId = useRef<string | null>(null);
	const activate = (id: string) => {
		markUnread(id, false);
		if (activeId.current !== null && activeId.current !== id) closeThreadOverlays();
		activeId.current = id;
	};

	const select = (id: string, name = members.find((entry) => entry.id === id)?.name) => {
		const path = threadUrl(name ?? null);
		if (path !== window.location.pathname)
			router.push(path + window.location.search + window.location.hash, { scroll: false });
		closeThreadOverlays();
	};

	const showPanel = (open: boolean) => {
		if (open && !panelOpen) setPanelOpenings((count) => count + 1);
		if (!open) profileEditor.setEditingId(null);
		if (isTablet) setTabletPanelOpen(open);
		else save("bot.panel", open ? "open" : "closed");
	};

	const openPage = (next: Page, item?: string) => {
		setPage({ page: next, item: item ?? null });
		const hash = item === undefined ? `#${next}` : `#${next}/${encodeURIComponent(item)}`;
		if (window.location.hash !== hash) window.history.pushState(null, "", hash);
	};
	const closePage = () => {
		setPage(null);
		if (pageInHash() !== null)
			window.history.pushState(null, "", window.location.pathname + window.location.search);
	};
	useEffect(() => {
		const onHash = () => setPage(pageInHash());
		onHash();
		window.addEventListener("hashchange", onHash);
		return () => window.removeEventListener("hashchange", onHash);
	}, []);

	const leavePage = () => {
		if (memoryPage.current) memoryPage.current.close();
		else closePage();
	};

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
					? `(${pending}) Chibu`
					: "Chibu";
	}, [pending, needed]);

	const reconnecting = online ? null : (
		<div className="fixed bottom-[calc(3.75rem+max(1rem,env(safe-area-inset-bottom)))] left-1/2 z-40 -translate-x-1/2 rounded-full border border-input bg-card px-3 py-1.5 text-sm text-muted-foreground shadow-float">
			Reconnecting…
		</div>
	);

	// The page must render even while loading, or Next cannot validate instant navigation.
	if (board === null)
		return (
			<>
				<div className="grid h-dvh overflow-hidden bg-ground sm:grid-cols-[var(--saved-sidebar-width,300px)_minmax(0,1fr)_auto]">
					<ConsoleContext value={null}>{children}</ConsoleContext>
				</div>
				{reconnecting}
			</>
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
				style={{ "--saved-panel-width": panelOpen ? `${panelWidth}px` : "0px" } as CSSProperties}
				data-panel={panelOpen ? "open" : "closed"}
				data-resizing={resizing ? "" : undefined}
			>
				<ConsoleContext
					value={{
						board,
						isTablet,
						isMobile,
						sidebarOpen,
						toggleSidebar: () => save("bot.sidebar", sidebarOpen ? "closed" : "open"),
						rosterOpen,
						setRosterOpen,
						panelOpen,
						panelOpenings,
						showPanel,
						openComputer: (botId, requestId) => setComputer({ botId, requestId }),
						computerView,
						select,
						activate,
						editProfile: (id, name) => {
							select(id, name);
							showPanel(true);
							profileEditor.edit(id);
						},
						hire: () => setHiring(true),
						openPage,
						unread,
						markUnread,
						refresh,
						profileEditor,
						setHover,
						setResizing,
					}}
				>
					{children}
				</ConsoleContext>
			</div>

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
				isDrawer={isPageDrawer}
				onClose={leavePage}
				label={
					shownPage?.page === "usage"
						? "Usage"
						: shownPage?.page === "memory"
							? "Memory"
							: shownPage?.page === "models"
								? "Models"
								: shownPage?.page === "settings"
									? "Settings"
									: "Connectors"
				}
			>
				{shownPage?.page === "usage" ? <UsagePage onClose={closePage} members={members} /> : null}
				{shownPage?.page === "memory" ? (
					<MemoryPage
						key={shownPage.item}
						ref={memoryPage}
						initialListKey={shownPage.item}
						onClose={closePage}
						members={members}
					/>
				) : null}
				{shownPage?.page === "models" ? <ModelsPage onClose={closePage} /> : null}
				{shownPage?.page === "settings" ? (
					<SettingsPage
						key={shownPage.item}
						initialArea={shownPage.item}
						profile={board.profile}
						onChanged={refresh}
						exportable={board.exportable === true}
						onClose={closePage}
					/>
				) : null}
				{shownPage?.page === "connectors" ? (
					<ConnectorsPage initialId={shownPage.item} onClose={closePage} />
				) : null}
			</PageDialog>

			<HireDialog
				open={hiring}
				taken={members.map((entry) => entry.name)}
				onClose={() => setHiring(false)}
				onHired={async (bot) => {
					await refresh();
					select(bot.id, bot.name);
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
			<span className="text-muted-foreground">{member.action ?? member.title}</span>
		</div>
	);
}
