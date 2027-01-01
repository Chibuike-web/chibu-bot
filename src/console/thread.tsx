"use client";

import { useRouter } from "next/navigation";
import { useContext, useEffect, useState } from "react";

import { threadUrl } from "../../agent/lib/thread-url";

import { ChatPane } from "./chat";
import { ConsoleContext } from "./console-context";
import { DetailsPanel } from "./panel";
import { PanelFrame } from "./panel-frame";
import { ThreadSkeleton } from "./skeletons";
import type { Member } from "./types";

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

export function Thread({ name }: { name: string }) {
	const thread = useContext(ConsoleContext);
	const router = useRouter();
	const members = thread?.board.members;
	const named = members?.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
	const [openId, setOpenId] = useState<string>();
	if (named && named.id !== openId) setOpenId(named.id);
	const member = named ?? members?.find((entry) => entry.id === openId);

	// Effects run only while this page is visible: Next keeps hidden pages mounted.
	const path = members && threadUrl(member?.name ?? null);
	useEffect(() => {
		if (path === undefined || window.location.pathname === path) return;
		router.replace(path + window.location.search + window.location.hash, { scroll: false });
	}, [router, path]);
	useEffect(() => {
		if (member) thread?.activate(member.id);
	}, [member?.id]);

	if (thread === null) return <ThreadSkeleton />;
	if (member === undefined) return null;
	const { board, isTablet, isMobile, showPanel, computerView } = thread;

	const details = (
		<DetailsPanel
			key={`${member.id}:${thread.panelOpenings}`}
			member={member}
			members={board.members}
			activity={board.activity}
			user={board.user}
			onClose={() => showPanel(false)}
			onSelect={(id) => {
				thread.select(id);
				if (isTablet) showPanel(false);
			}}
			onTakeover={() => {
				thread.openComputer(computerFor(member, board.members).id, null);
				if (isTablet) showPanel(false);
			}}
			onOpenMemory={(listKey) => thread.openPage("memory", listKey)}
			onChanged={thread.refresh}
			onHover={thread.setHover}
			profileEditor={thread.profileEditor}
		/>
	);
	return (
		<>
			<ChatPane
				key={member.room}
				member={member}
				members={board.members}
				activity={board.activity}
				user={board.user}
				onBack={() => thread.setRosterOpen(true)}
				sidebarOpen={thread.sidebarOpen}
				onToggleSidebar={thread.toggleSidebar}
				panelOpen={thread.panelOpen}
				onPanelOpenChange={showPanel}
				details={isTablet && !isMobile ? details : null}
				onSelect={thread.select}
				computerError={board.computer.error}
				onChanged={thread.refresh}
				onOpenComputer={(requestId) =>
					thread.openComputer(computerFor(member, board.members).id, requestId)
				}
				computer={isTablet ? computerView : null}
			/>
			{isTablet && !isMobile ? null : (
				<PanelFrame
					mode={isMobile ? "screen" : "side"}
					open={thread.panelOpen}
					onOpenChange={showPanel}
					onResizing={thread.setResizing}
					computer={computerView}
				>
					{details}
				</PanelFrame>
			)}
		</>
	);
}
