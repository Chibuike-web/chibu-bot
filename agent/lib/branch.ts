import { transcriptOf } from "eve/client";
import type { SessionStreamEvent } from "eve/client";

import type { SaidMessage } from "./roomstate";

/** The newest messages a branched session starts from. */
export const BRANCH_MESSAGES = 40;

interface Event {
	readonly type?: string;
	readonly data?: { readonly kind?: string };
	readonly meta?: { readonly at?: string };
}

/** Something the person said, or a text the Bot finished: the only things a branch can go back to. */
function isMessage(event: Event): boolean {
	return (
		event.type === "delivery.consumed" ||
		(event.type === "content.completed" && event.data?.kind === "text")
	);
}

/**
 * Reads a thread's sessions in order, oldest first, and returns its newest
 * messages up to and including the one said at `eventAt`, from eve's own
 * transcript (user text and completed assistant text). Null when no message
 * was said then.
 *
 * A message is found by its time because its thread key moves when an earlier
 * session can only be read back as the messages the room kept.
 */
export async function foldUntil(
	sessionIds: readonly string[],
	read: (sessionId: string) => AsyncIterable<unknown>,
	eventAt: string,
): Promise<readonly SaidMessage[] | null> {
	// Each session's transcript is its own: a later one's must not overwrite an earlier one's.
	const messages: SaidMessage[] = [];
	for (const sessionId of sessionIds) {
		const events: SessionStreamEvent[] = [];
		let found = false;
		for await (const value of read(sessionId)) {
			const event = value as Event;
			const isThen = event.meta?.at === eventAt;
			if (found && !isThen) break;
			events.push(value as SessionStreamEvent);
			if (isThen && isMessage(event)) found = true;
		}
		for (const { role, text } of transcriptOf(events, { maxMessages: BRANCH_MESSAGES }).messages)
			messages.push({ role, text });
		if (found) return messages.slice(-BRANCH_MESSAGES);
	}
	return null;
}
