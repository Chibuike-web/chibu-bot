"use client";

import { Drawer } from "@base-ui/react/drawer";
import {
	type CSSProperties,
	type ReactNode,
	useEffect,
	useState,
	useSyncExternalStore,
	type KeyboardEvent,
} from "react";

import { cn } from "@/lib/utils";

import { save, useSaved } from "./saved";

const PANEL_DEFAULT_WIDTH = 300;
const PANEL_MIN_WIDTH = 280;
const PANEL_MAX_WIDTH = 900;
const SIDEBAR_WIDTH = 300;
const CHAT_MIN_WIDTH = 380;
const KEY_STEP = 24;

function subscribeToResize(onResize: () => void): () => void {
	window.addEventListener("resize", onResize);
	return () => window.removeEventListener("resize", onResize);
}

/**
 * A right-hand pane's width: what the operator dragged it to, remembered in this
 * browser under `key`, and narrowed while the window is too small to fit it beside
 * the chat. `max` is the widest it can be in the window as it is now.
 */
export function usePanelWidth(key = "bot.panel-width", initial = PANEL_DEFAULT_WIDTH) {
	const saved = Number(useSaved(key, String(initial)));
	const [dragged, setDragged] = useState<number | null>(null);
	const preferred = dragged ?? (Number.isFinite(saved) && saved > 0 ? saved : initial);
	const viewport = useSyncExternalStore(
		subscribeToResize,
		() => window.innerWidth,
		() => Infinity,
	);
	const max = Math.max(
		PANEL_MIN_WIDTH,
		Math.min(PANEL_MAX_WIDTH, viewport - SIDEBAR_WIDTH - CHAT_MIN_WIDTH),
	);
	const clamp = (width: number) => Math.round(Math.min(max, Math.max(PANEL_MIN_WIDTH, width)));

	useEffect(() => {
		if (dragged === null) return;
		const timer = window.setTimeout(() => save(key, String(dragged)), 250);
		return () => window.clearTimeout(timer);
	}, [key, dragged]);

	return {
		width: clamp(preferred),
		max,
		initial,
		setWidth: (width: number) => setDragged(clamp(width)),
	};
}

function PanelResizer({
	pane,
	onResizing,
}: {
	pane: ReturnType<typeof usePanelWidth>;
	onResizing: (resizing: boolean) => void;
}) {
	const { width, max, initial, setWidth } = pane;
	const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key === "ArrowLeft") setWidth(width + KEY_STEP);
		else if (event.key === "ArrowRight") setWidth(width - KEY_STEP);
		else return;
		event.preventDefault();
	};

	return (
		<div
			className="absolute inset-y-0 left-0 z-5 w-3 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-0 after:w-0.5 after:bg-transparent after:transition-colors after:content-[''] hover:after:bg-ring focus-visible:after:bg-ring in-data-resizing:after:bg-ring"
			role="separator"
			aria-orientation="vertical"
			aria-label="Resize the panel"
			aria-valuemin={PANEL_MIN_WIDTH}
			aria-valuemax={max}
			aria-valuenow={width}
			tabIndex={0}
			title="Drag to resize"
			onPointerDown={(event) => {
				if (event.button !== 0) return;
				event.currentTarget.setPointerCapture(event.pointerId);
				onResizing(true);
			}}
			onPointerMove={(event) => {
				if (event.currentTarget.hasPointerCapture(event.pointerId))
					setWidth(window.innerWidth - event.clientX);
			}}
			onLostPointerCapture={() => onResizing(false)}
			onKeyDown={nudge}
			onDoubleClick={() => setWidth(initial)}
		/>
	);
}

export function PanelFrame({
	mode,
	open,
	onOpenChange,
	onResizing,
	computer,
	children,
}: {
	mode: "screen" | "side";
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onResizing: (resizing: boolean) => void;
	computer: ReactNode;
	children: ReactNode;
}) {
	const panel = usePanelWidth();
	const dock = usePanelWidth("bot.dock-width", 600);

	if (mode === "screen")
		return (
			<Drawer.Root open={open} onOpenChange={onOpenChange} swipeDirection="right">
				<Drawer.Portal>
					<Drawer.Viewport className="fixed inset-0 z-50 flex touch-none">
						<Drawer.Popup
							aria-label="Details"
							className="flex h-full w-full translate-x-(--drawer-swipe-movement-x) touch-none overflow-hidden bg-panel pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] outline-none transition-transform duration-240 ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:translate-x-full data-starting-style:translate-x-full data-swiping:select-none data-swiping:duration-0"
						>
							<div className="flex min-w-0 flex-1 touch-auto flex-col">{children}</div>
						</Drawer.Popup>
					</Drawer.Viewport>
				</Drawer.Portal>
			</Drawer.Root>
		);

	// Animate the slot's width: grid columns sized `auto` do not animate.
	const docked = computer !== null;
	const pane = docked ? dock : panel;
	return (
		<div
			style={{ "--panel-width": `${pane.width}px` } as CSSProperties}
			className={cn(
				"panel-slot relative min-h-0 min-w-0 overflow-hidden transition-[width] duration-240 ease-[cubic-bezier(0.2,0,0,1)] in-data-[resizing]:transition-none motion-reduce:transition-none",
				open || docked ? "w-(--panel-width)" : "w-0",
			)}
			inert={!open && !docked}
		>
			<PanelResizer pane={pane} onResizing={onResizing} />
			{docked ? (
				computer
			) : (
				<div className="absolute inset-y-0 right-0 flex w-(--panel-width) flex-col overflow-hidden">
					{children}
				</div>
			)}
		</div>
	);
}
