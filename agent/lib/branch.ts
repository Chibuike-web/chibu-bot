import { transcriptOf } from "eve/client";
import type { SessionStreamEvent } from "eve/client";

import { textOfParts, textOfValue } from "./events";
import type { Branch, SaidMessage } from "./roomstate";

/** The newest messages a branched session starts from. */
export const BRANCH_MESSAGES = 40;

interface Event {
	readonly type?: string;
	readonly data?: {
		readonly parts?: readonly { readonly kind: string; readonly text?: string }[];
		readonly kind?: string;
		readonly value?: unknown;
	};
	readonly meta?: { readonly at?: string };
}

/** What a person said, or a finished text the Bot wrote: the only things a branch can go back to. */
function said(event: Event): SaidMessage | null {
	if (event.type === "delivery.consumed")
		return { role: "user", text: textOfParts(event.data?.parts as never) };
	if (event.type === "content.completed" && event.data?.kind === "text")
		return { role: "assistant", text: textOfValue(event.data.value) };
	return null;
}

/**
 * Reads a thread's sessions in order, oldest first, and returns its newest
 * messages up to and including the one said at `eventAt`, from eve's own
 * transcript (user text and completed assistant text), without what the thread
 * had already gone back past in `branches`. Null when no message was said then.
 *
 * A message is found by its time because its thread key moves when an earlier
 * session can only be read back as the messages the room kept.
 */
export async function foldUntil(
	sessionIds: readonly string[],
	read: (sessionId: string) => AsyncIterable<unknown>,
	eventAt: string,
	branches: readonly Branch[],
): Promise<readonly SaidMessage[] | null> {
	// Each session's transcript is its own: a later one's must not overwrite an earlier one's.
	const messages: SaidMessage[] = [];
	// Newest first: a branch that was itself left behind must not hide what the thread later went back to.
	const passed: Branch[] = [];
	let until = eventAt;
	for (const branch of branches.toReversed()) {
		if (branch.at >= until) continue;
		passed.push(branch);
		until = branch.eventAt;
	}
	for (const sessionId of sessionIds) {
		const events: SessionStreamEvent[] = [];
		let point: SaidMessage | null = null;
		for await (const value of read(sessionId)) {
			const event = value as Event;
			const at = event.meta?.at ?? "";
			if (point !== null && at !== eventAt) break;
			if (passed.some((branch) => at > branch.eventAt && at <= branch.at)) continue;
			events.push(value as SessionStreamEvent);
			if (at === eventAt) point = said(event) ?? point;
		}
		for (const { role, text } of transcriptOf(events, { maxMessages: BRANCH_MESSAGES }).messages)
			messages.push({ role, text });
		if (point !== null) {
			// The transcript leaves out stopped replies and what the Bot says between tools, but the point itself always belongs.
			const last = messages.at(-1);
			if (last?.role !== point.role || last.text !== point.text) messages.push(point);
			return messages.slice(-BRANCH_MESSAGES);
		}
	}
	return null;
}
