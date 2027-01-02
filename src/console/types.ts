import type { Board, Member, Presence, Routine } from "../../agent/lib/board";
import type { LibraryItem } from "../../agent/lib/library";
import type { ActivityEvent } from "../../agent/lib/types";

/** The console renders exactly what the agent's board route returns. */
export type { ActivityEvent, Board, LibraryItem, Member, Presence, Routine };

export interface BoardResponse extends Board {
	readonly user: string;
	readonly profile?: Profile;
}

export interface Profile {
	readonly name: string;
	readonly avatarUrl: string | null;
	readonly source: "header" | "vercel" | "account" | "workspace" | "none";
	readonly photo?: string | null;
	readonly email?: string;
}

/** An avatar the pointer is over, and where to anchor its card. */
export interface Hover {
	readonly member: Member;
	readonly rect: DOMRect;
}
