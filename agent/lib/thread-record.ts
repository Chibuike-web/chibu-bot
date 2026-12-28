import { textOfParts, textOfValue } from "./events";
import { earlierSessions, type RoomState, type SaidMessage } from "./roomstate";
import { deleteDoc, listDocs, store, writeDoc } from "./store";

/**
 * A thread's own copy of what its chat shows, one document per event. Under
 * `eve dev` a restart deletes the sessions; the chat is read back from this
 * (see `past-session.ts`), and the thread's next session is told what was said.
 * Written by `hooks/thread.ts`.
 */
export interface RecordedEvent {
	readonly type: string;
	readonly data: unknown;
	readonly meta: {
		readonly position: { readonly line: number; readonly index: number };
		readonly at: string;
	};
}

const threadPrefix = (workspaceId: string, room: string) => `threads/${workspaceId}/${room}/`;
const sessionPrefix = (workspaceId: string, room: string, sessionId: string) =>
	`${threadPrefix(workspaceId, room)}${sessionId}/`;

export async function recordEvent(
	workspaceId: string,
	room: string,
	sessionId: string,
	event: RecordedEvent,
): Promise<void> {
	const { line, index } = event.meta.position;
	// Padded, so listing the keys gives the events in order.
	const place = `${String(line).padStart(9, "0")}_${String(index).padStart(4, "0")}`;
	await writeDoc(`${sessionPrefix(workspaceId, room, sessionId)}${place}.json`, event);
}

export function recordedEvents(
	workspaceId: string,
	room: string,
	sessionId: string,
): Promise<RecordedEvent[]> {
	return listDocs<RecordedEvent>(sessionPrefix(workspaceId, room, sessionId));
}

export async function forgetThread(workspaceId: string, room: string): Promise<void> {
	const keys = await store().list(threadPrefix(workspaceId, room));
	await Promise.all(keys.map(deleteDoc));
}

function messageOf({ type, data }: RecordedEvent): SaidMessage | null {
	if (type === "delivery.consumed") {
		const { parts } = data as { parts?: Parameters<typeof textOfParts>[0] };
		return { role: "user", text: textOfParts(parts) };
	}
	if (type === "content.completed") {
		const reply = data as { phase?: string; value?: unknown; interrupted?: boolean };
		if (reply.phase !== "reply" || reply.interrupted === true) return null;
		return { role: "assistant", text: textOfValue(reply.value) };
	}
	return null;
}

const MAX_MESSAGES = 40;
const MESSAGE_CHARS = 8000;

/** The conversation a new session carries on from: what the earlier ones heard, or since a branch, its start and what followed. */
export async function earlierMessages(
	state: RoomState | null,
	sessionId: string,
): Promise<SaidMessage[]> {
	if (state === null) return [];
	const start = state.branchStart;
	let messages: SaidMessage[] = [];
	for (const id of earlierSessions(state, sessionId).toReversed()) {
		if (messages.length >= MAX_MESSAGES) break;
		const heard: SaidMessage[] = [];
		for (const event of await recordedEvents(state.workspaceId, state.room, id)) {
			if (start !== undefined && event.meta.at <= start.at) continue;
			const message = messageOf(event);
			if (message === null || message.text.trim() === "") continue;
			heard.push({ role: message.role, text: message.text.slice(0, MESSAGE_CHARS) });
		}
		messages = [...heard, ...messages];
	}
	return [...(start?.messages ?? []), ...messages].slice(-MAX_MESSAGES);
}
