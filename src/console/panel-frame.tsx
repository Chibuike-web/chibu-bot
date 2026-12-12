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

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { save, useSaved } from "./saved";

const PANEL_DEFAULT_WIDTH = 300;
const PANEL_MIN_WIDTH = 280;
const PANEL_MAX_WIDTH = 900;
/** The sidebar's column, the room the chat keeps beside a wide panel, and the gaps around the panels. */
const SIDEBAR_WIDTH = 300;
const CHAT_MIN_WIDTH = 380;
const FRAME_INSET = 16;
const PANEL_GAP = 12;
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
function usePanelWidth(key = "bot.panel-width", initial = PANEL_DEFAULT_WIDTH) {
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
		Math.min(
			PANEL_MAX_WIDTH,
			viewport - SIDEBAR_WIDTH - CHAT_MIN_WIDTH - PANEL_GAP - 2 * FRAME_INSET,
		),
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
			// The 12px gap beside the panel is the grab strip, with a 2px line in its middle that lights
			// up while hovered, focused or dragged (the app carries data-resizing during a drag).
			className="absolute inset-y-0 left-0 z-5 w-3 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-[5px] after:w-0.5 after:bg-transparent after:transition-colors after:content-[''] hover:after:bg-ring focus-visible:after:bg-ring in-data-resizing:after:bg-ring"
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
					setWidth(window.innerWidth - FRAME_INSET - PANEL_GAP / 2 - event.clientX);
			}}
			onLostPointerCapture={() => onResizing(false)}
			onKeyDown={nudge}
			onDoubleClick={() => setWidth(initial)}
		/>
	);
}

// Keep this array stable across renders, or the Drawer re-snaps the sheet.
const SHEET_SNAP_POINTS = [0.6, 1];

export function PanelFrame({
	mode,
	open,
	onOpenChange,
	onResizing,
	computer,
	children,
}: {
	mode: "sheet" | "dialog" | "side";
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onResizing: (resizing: boolean) => void;
	computer: ReactNode;
	children: ReactNode;
}) {
	const panel = usePanelWidth();
	const dock = usePanelWidth("bot.dock-width", 600);

	if (mode === "sheet")
		return (
			<Drawer.Root
				open={open}
				onOpenChange={onOpenChange}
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
							<div className="relative min-h-0 flex-1 touch-auto">{children}</div>
						</Drawer.Popup>
					</Drawer.Viewport>
				</Drawer.Portal>
			</Drawer.Root>
		);
	if (mode === "dialog")
		return (
			<Dialog open={open} onOpenChange={onOpenChange}>
				<DialogContent
					showCloseButton={false}
					className="h-[min(760px,calc(100dvh-2rem))] w-[min(550px,calc(100%-2rem))] shadow-float sm:max-w-none"
				>
					<DialogTitle className="sr-only">Details</DialogTitle>
					{children}
				</DialogContent>
			</Dialog>
		);

	// Animate the slot's width: grid columns sized `auto` do not animate.
	const docked = computer !== null;
	const pane = docked ? dock : panel;
	return (
		<div
			style={{ "--panel-width": `${pane.width}px` } as CSSProperties}
			className={cn(
				"panel-slot relative min-h-0 min-w-0 overflow-hidden transition-[width] duration-240 ease-[cubic-bezier(0.2,0,0,1)] in-data-[resizing]:transition-none motion-reduce:transition-none",
				open || docked ? "w-[calc(var(--panel-width)+12px)]" : "w-0",
			)}
			inert={!open && !docked}
		>
			<PanelResizer pane={pane} onResizing={onResizing} />
			{docked ? (
				computer
			) : (
				<div className="absolute inset-y-0 right-0 flex w-(--panel-width) flex-col overflow-hidden rounded-3xl border *:min-h-0 *:flex-1">
					{children}
				</div>
			)}
		</div>
	);
}
