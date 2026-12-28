import type { RecordedEvent } from "./thread-record";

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
	/** It could not be read, so it reads back from the thread's own record. */
	readonly lost: boolean;
	/** eve no longer has it, as after a restart under `eve dev`. A session that is lost but not gone may be readable the next time. */
	readonly gone: boolean;
}

/** Closes a session a restart cut off mid-turn. Not one of eve's events: the console draws it (see `room-store.ts`). */
export const CUT_OFF = "thread.cut-off";

async function readLength(session: SessionReadable): Promise<number> {
	let length = 0;
	for await (const event of session.stream({ startIndex: -1, follow: false })) {
		const line = (event as { meta?: { position?: { line?: number } } }).meta?.position?.line;
		if (typeof line === "number") length = Math.max(length, line + 1);
	}
	return length;
}

/** It crosses eve's worker boundary as a plain error, so it is known by name. */
const saysGone = (error: unknown): boolean =>
	error instanceof Error && error.name === "WorkflowRunNotFoundError";

export async function sessionIsLost(session: SessionReadable): Promise<boolean> {
	try {
		await readLength(session);
		return false;
	} catch (error) {
		return saysGone(error);
	}
}

/** The record of a session eve no longer has, closed when its last turn never ended. */
function closed(events: readonly RecordedEvent[]): readonly RecordedEvent[] {
	const last = events.at(-1);
	const turn = events.findLast(
		(event) => event.type === "turn.started" || event.type === "turn.settled",
	);
	if (last === undefined || turn?.type !== "turn.started") return events;
	const position = { line: last.meta.position.line + 1, index: 0 };
	return [...events, { type: CUT_OFF, data: {}, meta: { position, at: last.meta.at } }];
}

function recordedSession(id: string, events: readonly RecordedEvent[], gone: boolean): PastSession {
	return {
		id,
		length: (events.at(-1)?.meta.position.line ?? -1) + 1,
		lost: true,
		gone,
		async *stream({ startIndex = 0 } = {}) {
			for (const event of events) if (event.meta.position.line >= startIndex) yield event;
		},
	};
}

const recordedLengths = new Map<string, number>();
const goneSessions = new Map<string, PastSession>();

/** A session of the thread that is over. Never pass the live one: what is read here is kept. */
export async function pastSession(
	id: string,
	session: SessionReadable,
	readRecord: () => Promise<readonly RecordedEvent[]>,
): Promise<PastSession> {
	const known = goneSessions.get(id);
	if (known !== undefined) return known;
	try {
		const length = recordedLengths.get(id) ?? (await readLength(session));
		recordedLengths.set(id, length);
		return { id, length, lost: false, gone: false, stream: (options) => session.stream(options) };
	} catch (error) {
		if (!saysGone(error)) return recordedSession(id, await readRecord(), false);
		const past = recordedSession(id, closed(await readRecord()), true);
		goneSessions.set(id, past);
		return past;
	}
}
