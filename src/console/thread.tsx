"use client";

import { useContext } from "react";

import { ChatPane } from "./chat";
import { ConsoleContext } from "./console-context";
import { DetailsPanel } from "./panel";
import { PanelFrame } from "./panel-frame";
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
	if (thread === null) return null;
	const { board, isTablet, isMobile, showPanel, computerView } = thread;
	// During a rename the URL still has the old name, so fall back to the open Bot.
	const member =
		board.members.find((entry) => entry.name.toLowerCase() === name.toLowerCase()) ??
		thread.member;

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
				onTogglePanel={() => showPanel(!thread.panelOpen)}
				onOpenPanel={() => showPanel(true)}
				onOpenComputer={(requestId) =>
					thread.openComputer(computerFor(member, board.members).id, requestId)
				}
				computer={isTablet ? computerView : null}
				onHover={thread.setHover}
			/>
			<PanelFrame
				mode={isMobile ? "sheet" : isTablet ? "dialog" : "side"}
				open={thread.panelOpen}
				onOpenChange={showPanel}
				onResizing={thread.setResizing}
				computer={computerView}
			>
				<DetailsPanel
					key={member.id}
					member={member}
					members={board.members}
					activity={board.activity}
					onClose={() => showPanel(false)}
					onSelect={(id) => {
						thread.select(id);
						if (isTablet) showPanel(false);
					}}
					onTakeover={() => {
						thread.openComputer(computerFor(member, board.members).id, null);
						if (isTablet) showPanel(false);
					}}
					onChanged={thread.refresh}
					onHover={thread.setHover}
					profileEditor={thread.profileEditor}
				/>
			</PanelFrame>
		</>
	);
}
