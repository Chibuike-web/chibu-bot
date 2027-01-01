"use client";

import { createContext, type ReactNode } from "react";

import type { useProfileEditor } from "./panel";
import type { Hover } from "./types";
import type { BoardState } from "./use-board";

export type Page = "usage" | "memory" | "connectors" | "models" | "settings";

export const ConsoleContext = createContext<{
	board: BoardState;
	isTablet: boolean;
	isMobile: boolean;
	sidebarOpen: boolean;
	toggleSidebar: () => void;
	rosterOpen: boolean;
	setRosterOpen: (open: boolean) => void;
	panelOpen: boolean;
	panelOpenings: number;
	showPanel: (open: boolean) => void;
	openComputer: (botId: string, requestId: string | null) => void;
	computerView: ReactNode;
	select: (id: string, name?: string) => void;
	activate: (id: string) => void;
	editProfile: (id: string, name: string) => void;
	hire: () => void;
	openPage: (page: Page, item?: string) => void;
	unread: ReadonlySet<string>;
	markUnread: (id: string, unread: boolean) => void;
	refresh: () => Promise<void>;
	profileEditor: ReturnType<typeof useProfileEditor>;
	setHover: (hover: Hover | null) => void;
	setResizing: (resizing: boolean) => void;
} | null>(null);
