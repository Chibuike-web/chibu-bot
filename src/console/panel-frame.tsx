"use client";

import { useEffect, useState, useSyncExternalStore, type KeyboardEvent } from "react";

import { save, useSaved } from "./saved";

/** How long the details panel takes to slide open or closed; matches the panel slot's transition in console.tsx. */
export const PANEL_SLIDE_MS = 240;

export const PANEL_DEFAULT_WIDTH = 300;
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

/**
 * The panel's left edge, dragged to make the team's computer and the panel wider
 * or narrower. Arrow keys work too, and a double-click puts it back.
 */
export function PanelResizer({
	pane,
	onResizing,
}: {
	pane: ReturnType<typeof usePanelWidth>;
	onResizing: (resizing: boolean) => void;
}) {
	const { width, max, setWidth: onWidth } = pane;
	const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key === "ArrowLeft") onWidth(width + KEY_STEP);
		else if (event.key === "ArrowRight") onWidth(width - KEY_STEP);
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
				event.preventDefault();
				event.currentTarget.setPointerCapture(event.pointerId);
				onResizing(true);
			}}
			onPointerMove={(event) => {
				if (event.currentTarget.hasPointerCapture(event.pointerId))
					onWidth(window.innerWidth - FRAME_INSET - PANEL_GAP / 2 - event.clientX);
			}}
			onLostPointerCapture={() => onResizing(false)}
			onKeyDown={nudge}
			onDoubleClick={() => onWidth(pane.initial)}
		/>
	);
}
