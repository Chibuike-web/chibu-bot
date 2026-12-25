import type { RoomMessage } from "./roomstate";

/** How to read a session's events: eve's fixed session handle. */
export type SessionReadable = {
	readonly id?: string;
	stream(options?: {
		startIndex?: number;
		follow?: boolean;
		signal?: AbortSignal;
	}): AsyncIterable<unknown>;
};

/** One of a thread's sessions that is over, read back in the thread. */
export interface PastSession extends SessionReadable {
	readonly id: string;
	/** How many lines it recorded: the last event's line, plus one, the same way `foldUntil` counts it, so the thread's keys agree. */
	readonly length: number;
	/** eve no longer has it, so it reads back as the messages the room kept. */
	readonly lost: boolean;
}

/** Its length, or null when eve no longer has the session, as after a restart under `eve dev`. */
async function readLength(session: SessionReadable): Promise<number | null> {
	let length = 0;
	try {
		for await (const event of session.stream({ startIndex: -1, follow: false })) {
			const line = (event as { meta?: { position?: { line?: number } } }).meta?.position?.line;
			if (typeof line === "number") length = Math.max(length, line + 1);
		}
	} catch (error) {
		// It crosses eve's worker boundary as a plain error, so it is known by name.
		if (error instanceof Error && error.name === "WorkflowRunNotFoundError") return null;
		// Unreadable: count it as empty rather than block the thread.
	}
	return length;
}

function lostSession(id: string, messages: readonly RoomMessage[]): PastSession {
	const kept = messages.filter((message) => message.sessionId === id);
	return {
		id,
		length: (kept.at(-1)?.position.line ?? -1) + 1,
		lost: true,
		async *stream({ startIndex = 0 } = {}) {
			for (const { role, text, position, at } of kept) {
				if (position.line < startIndex) continue;
				const meta = { position, at };
				if (role === "user")
					yield { type: "delivery.consumed", data: { parts: [{ kind: "text", text }] }, meta };
				else
					yield {
						type: "content.completed",
						data: { kind: "text", phase: "reply", value: text },
						meta,
					};
			}
		},
	};
}

const recordedLengths = new Map<string, number>();

/** A session of the thread that is over. Never pass the live one: its length is read once and kept. */
export async function pastSession(
	id: string,
	session: SessionReadable,
	messages: readonly RoomMessage[],
): Promise<PastSession> {
	const length = recordedLengths.get(id) ?? (await readLength(session));
	if (length === null) return lostSession(id, messages);
	recordedLengths.set(id, length);
	return { id, length, lost: false, stream: (options) => session.stream(options) };
}
