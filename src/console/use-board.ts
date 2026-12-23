"use client";

import { startTransition, useCallback, useEffect, useState } from "react";

import { api, SignedOutError } from "./api";
import type { ActivityEvent, BoardResponse, Member, Profile } from "./types";

export interface BoardState {
	readonly workspaceId: string;
	readonly user: string;
	readonly profile: Profile | null;
	readonly members: readonly Member[];
	/** Oldest first. */
	readonly activity: readonly ActivityEvent[];
	readonly computer: BoardResponse["computer"];
	/** Overdue work and dead runs; absent from a server that does not report them yet. */
	readonly health?: BoardResponse["health"];
	/** The deployment lets the console download the workspace as an export file. */
	readonly exportable?: boolean;
}

const POLL_MS = 3_000;

export function useBoard(): {
	board: BoardState | null;
	online: boolean;
	refresh: () => Promise<void>;
} {
	const [board, setBoard] = useState<BoardState | null>(null);
	const [online, setOnline] = useState(true);

	const refresh = useCallback(async () => {
		try {
			const response = await api("/bot/v1/state");
			if (!response.ok) throw new Error(`state ${response.status}`);
			const next = (await response.json()) as BoardResponse;
			startTransition(() => {
				setBoard({ ...next, profile: next.profile ?? null, activity: next.activity.toReversed() });
			});
			setOnline(true);
		} catch (error) {
			if (!(error instanceof SignedOutError)) setOnline(false);
		}
	}, []);

	useEffect(() => {
		void api("/bot/v1/jobs/sweep", { method: "POST" }).catch(() => undefined);
		let stopped = false;
		const poll = async () => {
			while (!stopped) {
				await refresh();
				await new Promise((resolve) => setTimeout(resolve, POLL_MS));
			}
		};
		void poll();
		return () => {
			stopped = true;
		};
	}, [refresh]);

	return { board, online, refresh };
}
