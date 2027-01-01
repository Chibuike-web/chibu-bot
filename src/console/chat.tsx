"use client";

import { cn } from "cn";
import { MonitorIcon, MonitorOffIcon, PanelLeftCloseIcon, PanelLeftOpenIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { HoverCard, HoverCardTrigger, HoverCardContent } from "@/components/ui/hover-card";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { api, errorMessage, SignedOutError } from "./api";
import { Avatar, memberColor } from "./avatar";
import { PRESENCE_LABEL } from "./format";
import { Composer } from "./composer";
import { TeamContext } from "./mentions";
import { buildTimeline, computerProblem, roomStore } from "./room-store";
import { useRoom } from "./use-room";
import { Transcript } from "./transcript";
import type { ActivityEvent, Member } from "./types";
import type { WorkInHand } from "../../agent/lib/board";

/** A teammate at work for this thread: whoever took a job asked here, and this Bot on work asked elsewhere. */
export interface Busy {
	readonly bot: Member;
	readonly job: WorkInHand;
}

function busyIn(member: Member, members: readonly Member[]): Busy[] {
	const out: Busy[] = [];
	for (const candidate of members) {
		for (const job of candidate.jobs) {
			if (job.status !== "running" && job.status !== "dispatched") continue;
			const askedHere = job.room === member.room;
			const mineFromElsewhere = candidate.id === member.id && !askedHere;
			if (!askedHere && !mineFromElsewhere) continue;
			if (candidate.id === member.id && askedHere) continue;
			out.push({ bot: candidate, job });
		}
	}
	return out;
}

/** Why a paused Bot does not answer, and the way back. */
function PausedNotice({ member, onChanged }: { member: Member; onChanged: () => Promise<void> }) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const resume = async () => {
		setBusy(true);
		setError(null);
		try {
			const response = await api(`/bot/v1/bots/${encodeURIComponent(member.id)}`, {
				method: "PATCH",
				body: JSON.stringify({ status: "active" }),
			});
			if (response.ok) await onChanged();
			else setError(await errorMessage(response, `Could not resume ${member.name}.`));
		} catch (caught) {
			if (!(caught instanceof SignedOutError)) setError(`Could not resume ${member.name}.`);
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="mx-auto mb-2 max-w-[760px]">
			<div
				className="flex items-center gap-3 rounded-xl border border-border bg-card py-2.5 pr-2.5 pl-3.5 text-sm"
				role="status"
			>
				<div className="min-w-0 flex-1">
					<p className="m-0 font-medium">{member.name} is paused</p>
					<p className="m-0 text-muted-foreground">
						Unfinished work waits, and new messages can&apos;t be sent.
					</p>
				</div>
				<Button variant="secondary" size="sm" disabled={busy} onClick={() => void resume()}>
					Resume
				</Button>
			</div>
			<AnimatedCollapse>
				{error === null ? null : (
					<p className="m-0 mt-1.5 text-sm text-destructive" role="alert">
						{error}
					</p>
				)}
			</AnimatedCollapse>
		</div>
	);
}

export function ChatPane({
	member,
	members,
	activity,
	user,
	onBack,
	sidebarOpen,
	onToggleSidebar,
	panelOpen,
	onPanelOpenChange,
	details,
	onOpenComputer,
	onSelect,
	computer,
	computerError,
	onChanged,
}: {
	member: Member;
	members: readonly Member[];
	activity: readonly ActivityEvent[];
	user: string;
	onBack: () => void;
	sidebarOpen: boolean;
	onToggleSidebar: () => void;
	panelOpen: boolean;
	onPanelOpenChange: (open: boolean) => void;
	details: ReactNode;
	/** Opens the computer to answer a Bot's request to take over its browser. */
	onOpenComputer: (requestId: string) => void;
	onSelect: (id: string) => void;
	computer: ReactNode;
	computerError: string | null;
	onChanged: () => Promise<void>;
}) {
	const store = roomStore(member.room);
	const room = useRoom(store);
	const timeline = useMemo(
		() => buildTimeline(member, room.items, activity, members),
		[member, room.items, activity, members],
	);
	const offering = timeline.some(
		(item) =>
			item.kind === "offer" && !item.old && room.offers.get(item.callId)?.outcome === "open",
	);
	const banner = member.kind === "hq" ? computerError : null;
	const paused = member.status === "paused";
	const busy = useMemo(() => busyIn(member, members), [member, members]);

	const panelButton = (
		<Button
			variant={panelOpen ? null : "ghost"}
			size="icon"
			className="absolute right-4 text-muted-foreground aria-pressed:bg-selected aria-pressed:text-foreground"
			aria-label="Team computer"
			aria-pressed={panelOpen}
			title={member.computer.active ? "The team's computer is in use" : "Team computer"}
			onClick={details === null ? () => onPanelOpenChange(!panelOpen) : undefined}
		>
			<MonitorIcon />
		</Button>
	);

	return (
		<TeamContext.Provider value={members}>
			<main
				className="chat relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-chat sm:pb-4"
				style={{ "--thread-color": memberColor(member) } as CSSProperties}
			>
				{/* The header floats: a chip with the face and name over the top of the thread, which scrolls beneath it. */}
				<header className="chat-head pointer-events-none absolute inset-x-0 top-0 z-4 box-content flex h-14 items-center gap-2 bg-linear-to-b from-chat from-[calc(1rem+env(safe-area-inset-top))] to-transparent px-4 pt-[env(safe-area-inset-top)] *:pointer-events-auto">
					<Button
						variant="ghost"
						size="icon"
						className="absolute left-4 text-muted-foreground sm:hidden"
						aria-label="Show Bots"
						onClick={onBack}
					>
						<PanelLeftOpenIcon />
					</Button>
					<Button
						variant="ghost"
						size="icon"
						className="absolute left-4 hidden text-muted-foreground sm:inline-flex"
						aria-label={sidebarOpen ? "Hide Bots" : "Show Bots"}
						aria-pressed={!sidebarOpen}
						title={sidebarOpen ? "Hide Bots" : "Show Bots"}
						onClick={onToggleSidebar}
					>
						{sidebarOpen ? <PanelLeftCloseIcon /> : <PanelLeftOpenIcon />}
					</Button>
					<HoverCard>
						<HoverCardTrigger
							delay={200}
							closeDelay={0}
							render={
								<button
									type="button"
									className="head-chip mx-auto inline-flex h-9 max-w-[60%] cursor-pointer items-center gap-2 rounded-full bg-card pr-4 pl-1.5 shadow-raised"
									aria-label={`Show ${member.name}'s details`}
									onClick={() => onPanelOpenChange(true)}
								>
									<Avatar member={member} size={24} />
									<span className="min-w-0 truncate text-sm font-medium">{member.name}</span>
								</button>
							}
						/>
						<HoverCardContent
							sideOffset={8}
							alignOffset={0}
							className="w-fit max-w-65 px-2.5 py-1.5"
						>
							<b className="block font-medium">
								{member.name} ·{" "}
								{member.status === "paused" ? "Paused" : PRESENCE_LABEL[member.presence]}
							</b>
							<span className="text-muted-foreground">{member.action ?? member.title}</span>
						</HoverCardContent>
					</HoverCard>
					{details === null ? (
						panelButton
					) : (
						<Popover modal open={panelOpen} onOpenChange={onPanelOpenChange}>
							<PopoverTrigger render={panelButton} />
							<PopoverContent
								align="end"
								sideOffset={8}
								collisionAvoidance={{ side: "none" }}
								aria-label="Details"
								className="max-h-[calc(var(--available-height)-1rem)] w-90 gap-0 overflow-hidden p-0"
							>
								{details}
							</PopoverContent>
						</Popover>
					)}
				</header>
				<Transcript
					member={member}
					room={room}
					timeline={timeline}
					activity={activity}
					busy={busy}
					user={user}
					store={store}
					onOpenComputer={onOpenComputer}
					onSelect={onSelect}
					className={cn(
						"motion-safe:transition-[padding-bottom] motion-safe:duration-200 motion-safe:ease-smooth-out",
						banner === null && !paused ? "pb-28" : "pb-52 sm:pb-44",
					)}
				/>
				<div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] before:absolute before:inset-0 before:-z-10 before:bg-chat after:absolute after:inset-x-0 after:bottom-full after:-z-10 after:h-12 after:bg-chat after:[mask-image:linear-gradient(to_top,#000,rgb(0_0_0/0.987)_8.1%,rgb(0_0_0/0.951)_15.5%,rgb(0_0_0/0.896)_22.5%,rgb(0_0_0/0.825)_29%,rgb(0_0_0/0.741)_35.3%,rgb(0_0_0/0.648)_41.2%,rgb(0_0_0/0.55)_47.1%,rgb(0_0_0/0.45)_52.9%,rgb(0_0_0/0.352)_58.8%,rgb(0_0_0/0.259)_64.7%,rgb(0_0_0/0.175)_71%,rgb(0_0_0/0.104)_77.5%,rgb(0_0_0/0.049)_84.5%,rgb(0_0_0/0.013)_91.9%,transparent)] sm:pb-4 [&>*]:pointer-events-auto">
					<AnimatedCollapse>
						{banner === null ? null : (
							<div
								className="mx-auto mb-2 flex max-w-[760px] items-start gap-3 rounded-xl border border-border bg-card py-2.5 pr-2.5 pl-3.5 text-sm"
								role="status"
							>
								<MonitorOffIcon className="mt-0.5 size-4 flex-none text-destructive" />
								<div className="flex min-w-0 flex-1 flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
									<div className="min-w-0 flex-1">
										<p className="m-0 font-medium">The team computer has a problem</p>
										<p className="m-0 text-muted-foreground">{computerProblem(banner)}</p>
									</div>
									<Button
										variant="secondary"
										size="sm"
										onClick={() => window.location.assign("#settings/team-computer")}
									>
										Open settings
									</Button>
								</div>
							</div>
						)}
					</AnimatedCollapse>
					{paused ? <PausedNotice member={member} onChanged={onChanged} /> : null}
					<Composer member={member} live={room.live} offering={offering} store={store} />
				</div>
				{computer ? (
					<>
						<div className="fixed inset-0 z-50 backdrop-blur-sm" />
						<div className="fixed inset-0 z-50 flex animate-in overflow-y-auto duration-240 ease-[cubic-bezier(0.2,0,0,1)] slide-in-from-bottom motion-reduce:animate-none sm:animate-none sm:p-4">
							{computer}
						</div>
					</>
				) : null}
			</main>
		</TeamContext.Provider>
	);
}
