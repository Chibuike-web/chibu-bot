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
	/** It could not be read, so it reads back as the messages the room kept. */
	readonly lost: boolean;
	/** eve no longer has it, as after a restart under `eve dev`. A session that is lost but not gone may be readable the next time. */
	readonly gone: boolean;
}

async function readLength(session: SessionReadable): Promise<number> {
	let length = 0;
	for await (const event of session.stream({ startIndex: -1, follow: false })) {
		const line = (event as { meta?: { position?: { line?: number } } }).meta?.position?.line;
		if (typeof line === "number") length = Math.max(length, line + 1);
	}
	return length;
}

function lostSession(id: string, messages: readonly RoomMessage[], gone: boolean): PastSession {
	const kept = messages.filter((message) => message.sessionId === id);
	return {
		id,
		length: (kept.at(-1)?.position.line ?? -1) + 1,
		lost: true,
		gone,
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
	try {
		const length = recordedLengths.get(id) ?? (await readLength(session));
		recordedLengths.set(id, length);
		return { id, length, lost: false, gone: false, stream: (options) => session.stream(options) };
	} catch (error) {
		// It crosses eve's worker boundary as a plain error, so it is known by name.
		const gone = error instanceof Error && error.name === "WorkflowRunNotFoundError";
		return lostSession(id, messages, gone);
	}
}
