"use client";

import { ChevronLeftIcon, MonitorIcon } from "lucide-react";
import { type CSSProperties, useMemo, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { Avatar, memberColor } from "./avatar";
import { Composer } from "./composer";
import { TeamContext } from "./mentions";
import { buildTimeline, roomStore } from "./room-store";
import { Transcript } from "./transcript";
import type { ActivityEvent, Hover, Member } from "./types";
import type { WorkInHand } from "../../agent/lib/board";

/**
 * Bots at work whose progress belongs in this thread: from HQ's desk, every
 * Bot on a job; in a Bot's own thread, that Bot, unless its live turn is
 * already showing. Work runs in the background after HQ's turn ends, so this
 * is what keeps the thread from looking asleep until the result comes back.
 */
/** A teammate at work for this thread: whoever took a job asked here, and this Bot on work asked elsewhere. */
export interface Busy {
	readonly bot: Member;
	readonly job: WorkInHand;
}

function busyIn(member: Member, members: readonly Member[], live: boolean): Busy[] {
	const out: Busy[] = [];
	for (const candidate of members) {
		for (const job of candidate.jobs) {
			if (job.status !== "running" && job.status !== "dispatched") continue;
			const askedHere = job.room === member.room;
			const mineFromElsewhere = candidate.id === member.id && !askedHere;
			if (!askedHere && !mineFromElsewhere) continue;
			// The thread's own turn already shows that it is thinking.
			if (candidate.id === member.id && live && askedHere) continue;
			out.push({ bot: candidate, job });
		}
	}
	return out;
}

export function ChatPane({
	member,
	members,
	activity,
	user,
	onBack,
	sidebarOpen,
	onToggleSidebar,
	onToggleComputer,
	onOpenComputer,
	onHover,
}: {
	member: Member;
	members: readonly Member[];
	activity: readonly ActivityEvent[];
	user: string;
	onBack: () => void;
	sidebarOpen: boolean;
	onToggleSidebar: () => void;
	onToggleComputer: () => void;
	/** Opens the computer to answer a Bot's request to take over its browser. */
	onOpenComputer: (requestId: string) => void;
	onHover: (hover: Hover | null) => void;
}) {
	const store = roomStore(member.room);
	const room = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
	const timeline = useMemo(
		() => buildTimeline(member, room.items, activity, members),
		[member, room.items, activity, members],
	);
	const busy = useMemo(() => busyIn(member, members, room.live), [member, members, room.live]);

	return (
		<TeamContext.Provider value={members}>
			<main
				className="chat relative flex min-h-0 min-w-0 flex-col bg-chat"
				style={{ "--you": memberColor(member) } as CSSProperties}
			>
				{/* The header floats: a chip with the face and name over the top of the thread, which scrolls beneath it. */}
				<header className="chat-head pointer-events-none absolute inset-x-0 top-0 z-4 flex h-14 items-center gap-2 bg-linear-to-b from-chat from-30% to-transparent px-3 *:pointer-events-auto">
					<Button
						variant="ghost"
						size="icon"
						className="hidden text-muted-foreground max-[760px]:inline-flex"
						aria-label="Back to Bots"
						onClick={onBack}
					>
						<ChevronLeftIcon />
					</Button>
					<Button
						variant="ghost"
						size="icon"
						className="absolute left-3 text-muted-foreground max-[760px]:hidden"
						aria-label={sidebarOpen ? "Hide Bots" : "Show Bots"}
						aria-pressed={!sidebarOpen}
						title={sidebarOpen ? "Hide Bots" : "Show Bots"}
						onClick={onToggleSidebar}
					>
						<svg
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeLinecap="round"
							strokeLinejoin="round"
							aria-hidden
						>
							<path d="M13 3H11C7.22876 3 5.34315 3 4.17157 4.17157C3 5.34315 3 7.22876 3 11V13C3 16.7712 3 18.6569 4.17157 19.8284C5.34315 21 7.22876 21 11 21H13C16.7712 21 18.6569 21 19.8284 19.8284C21 18.6569 21 16.7712 21 13V11C21 7.22876 21 5.34315 19.8284 4.17157C18.6569 3 16.7712 3 13 3Z" />
							<path
								d="M8.5 7.5V16.5"
								className={cn(
									"transition-[translate,opacity] duration-240 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
									!sidebarOpen && "-translate-x-1 opacity-0",
								)}
							/>
						</svg>
					</Button>
					<span className="head-chip mx-auto inline-flex h-9 max-w-[60%] items-center gap-2 rounded-full bg-card pr-4 pl-1.5 shadow-[0_0_0_1px_var(--border),0_1px_4px_rgb(0_0_0/5%)]">
						<Avatar member={member} size={24} onHover={onHover} />
						<span className="min-w-0 truncate text-sm font-medium">{member.name}</span>
					</span>
					<Button
						variant="ghost"
						size="icon"
						className={cn(
							"absolute right-3 text-muted-foreground",
							member.computer.active && "text-brand hover:text-brand",
						)}
						aria-label="Team computer"
						title={member.computer.active ? "The team's computer is in use" : "Team computer"}
						onClick={onToggleComputer}
					>
						<MonitorIcon />
					</Button>
				</header>
				<Transcript
					member={member}
					room={room}
					timeline={timeline}
					busy={busy}
					user={user}
					store={store}
					onOpenComputer={onOpenComputer}
				/>
				<Composer member={member} live={room.live} store={store} />
			</main>
		</TeamContext.Provider>
	);
}
