import type { HookContext, HookDefinition } from "eve/hooks";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ThreadEvent } from "../agent/lib/events";

/** What a thread keeps when its session is gone: what its next session is told, and what the chat shows. */

type Handlers = Record<string, (event: unknown, ctx: HookContext) => Promise<void>>;

const session = (id: string) => ({
	id,
	auth: {
		current: {
			principalId: "operator",
			principalType: "user",
			attributes: { workspaceId: "default", room: "desk" },
		},
		initiator: null,
	},
});

async function record(
	sessionId: string,
	line: number,
	type: string,
	data: object,
	index = 0,
): Promise<void> {
	const { default: audit } = await import("../agent/hooks/audit");
	const { default: thread } = await import("../agent/hooks/thread");
	const ctx = {
		session: session(sessionId),
		position: { line, index },
		now: new Date(),
	} as unknown as HookContext;
	for (const hook of [audit, thread] as HookDefinition[])
		await (hook.events as unknown as Handlers)[type]?.({ type, data }, ctx);
}

/** The person's message, as eve records it: the turn starts, then takes the message in. */
async function you(sessionId: string, line: number, text: string): Promise<void> {
	await record(sessionId, line, "turn.started", {});
	await record(sessionId, line, "delivery.consumed", { parts: [{ kind: "text", text }] }, 1);
}

const hq = (sessionId: string, line: number, value: string, more: object = {}) =>
	record(sessionId, line, "content.completed", { kind: "text", phase: "reply", value, ...more });

const settled = (sessionId: string, line: number) =>
	record(sessionId, line, "turn.settled", { outcome: "completed" });

/** When the message was said, which is what the console goes back to. */
async function saidAt(sessionId: string, text: string): Promise<string | undefined> {
	const { recordedEvents } = await import("../agent/lib/thread-record");
	const events = await recordedEvents("default", "desk", sessionId);
	return events.find((event) => JSON.stringify(event.data).includes(text))?.meta.at;
}

async function toldTo(sessionId: string, turnId = "turn_0"): Promise<string | null> {
	const { default: earlier } = await import("../agent/instructions/earlier");
	// eve does not export how it resolves a dynamic instruction, so it is read by the symbol `defineDynamic` keeps it under.
	const resolve = (earlier as unknown as Record<symbol, (ctx: unknown) => Promise<unknown>>)[
		Symbol.for("eve.dynamic")
	]!;
	const instruction = await resolve({
		turn: { id: turnId },
		session: session(sessionId),
		memo: (_key: unknown, compute: () => Promise<unknown>) => compute(),
	});
	return instruction === null ? null : (instruction as { content: string }).content;
}

beforeEach(() => {
	vi.resetModules();
	vi.stubEnv("BOT_STORE", "memory");
});

describe("a thread that moved to a fresh session", () => {
	it("is told what was said before, though the old session no longer exists", async () => {
		await you("s1", 1, "I moved to Austin.");
		await hq("s1", 3, "Noted.");
		await you("s2", 1, "Which city did I move to?");

		const told = await toldTo("s2");
		expect(told).toContain('{"role":"user","text":"I moved to Austin."}');
		expect(told).toContain('{"role":"assistant","text":"Noted."}');
		expect(told).not.toContain("Which city did I move to?");
	});

	it("still remembers after a second restart", async () => {
		await you("s1", 1, "I moved to Austin.");
		await you("s2", 1, "I like tacos.");
		await you("s3", 1, "Lunch?");

		const told = await toldTo("s3");
		expect(told).toContain("I moved to Austin.");
		expect(told).toContain("I like tacos.");
	});

	it("is told once, on its first turn, and never in a new thread", async () => {
		await you("s1", 1, "I moved to Austin.");
		expect(await toldTo("s1")).toBeNull();
		await you("s2", 1, "Lunch?");
		expect(await toldTo("s2", "turn_1")).toBeNull();
	});

	it("keeps each message once, and leaves out a reply that was stopped", async () => {
		await you("s1", 1, "Hello.");
		await hq("s1", 3, "Hi!");
		await hq("s1", 3, "Hi!");
		await hq("s1", 5, "Let me exp", { interrupted: true });
		await you("s2", 1, "Lunch?");

		const told = await toldTo("s2");
		expect(told?.split("Hi!")).toHaveLength(2);
		expect(told).not.toContain("Let me exp");
	});

	it("keeps the newest 40 messages", async () => {
		for (let n = 1; n <= 41; n += 1) await you("s1", n, `Message ${n}.`);
		const told = await toldTo("s2");
		expect(told).not.toContain("Message 1.");
		expect(told).toContain("Message 2.");
		expect(told).toContain("Message 41.");
	});
});

describe("a thread that was started over", () => {
	it("remembers nothing, not even a reply the old session finished late", async () => {
		await you("s1", 1, "I moved to Austin.");
		const rooms = await import("../agent/lib/roomstate");
		await rooms.resetRoom("default", "desk");
		await hq("s1", 3, "Austin is lovely.");
		await you("s2", 1, "Lunch?");
		expect(await toldTo("s2")).toBeNull();
	});

	it("leaves no record of what was said", async () => {
		await you("s1", 1, "I moved to Austin.");
		const { forgetThread, recordedEvents } = await import("../agent/lib/thread-record");
		await forgetThread("default", "desk");
		expect(await recordedEvents("default", "desk", "s1")).toEqual([]);
	});
});

const LOST = Object.assign(new Error('No host in this realm holds session "s1".'), {
	name: "WorkflowRunNotFoundError",
});

type Session = { id: string; stream: (options?: object) => AsyncIterable<unknown> };

/** The room routes' handlers, with an eve that lost every session but `live` and `past`. */
async function call(
	method: string,
	path: string,
	live: Session | null,
	init: { query?: string; body?: object; past?: Session } = {},
): Promise<Response> {
	const { default: ops } = await import("../agent/channels/ops");
	type Route = {
		method: string;
		path: string;
		handler: (request: Request, args: unknown) => Promise<Response>;
	};
	const route = (ops as unknown as { routes: Route[] }).routes.find(
		(candidate) => candidate.method === method && candidate.path === `/bot/v1/rooms/:room/${path}`,
	)!;
	const lost = (id: string) => ({
		id,
		cancel: async () => undefined,
		stream: () => ({
			[Symbol.asyncIterator]: () => ({ next: () => Promise.reject(LOST) }),
		}),
	});
	return route.handler(
		new Request(`http://localhost/bot/v1/rooms/desk/${path}${init.query ?? ""}`, {
			method,
			...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
		}),
		{
			params: { room: "desk" },
			resolveSession: async () => live ?? undefined,
			attachSession: (id: string) =>
				[live, init.past].find((session) => session?.id === id) ?? lost(id),
		},
	);
}

async function sent(response: Response): Promise<ThreadEvent[]> {
	return (await response.text())
		.split("\n")
		.filter((line) => line.trim() !== "")
		.map((line) => JSON.parse(line));
}

/** The messages a read of the thread puts on screen, as `[key, text]`. */
async function shown(response: Response): Promise<[string, string][]> {
	const messages: [string, string][] = [];
	for (const { type, key, data } of await sent(response)) {
		const said = data as { parts: { text: string }[]; value: string };
		if (type === "delivery.consumed") messages.push([key, said.parts[0]!.text]);
		if (type === "content.completed") messages.push([key, said.value]);
	}
	return messages;
}

const liveSession = (id: string, line: number, text: string, at = new Date().toISOString()) => ({
	id,
	cancel: async () => undefined,
	async *stream({ startIndex = 0 }: { startIndex?: number } = {}) {
		if (startIndex <= line)
			yield {
				type: "delivery.consumed",
				data: { parts: [{ kind: "text", text }] },
				meta: { position: { line, index: 0 }, at },
			};
	},
});

/** A session that can be read again after its first read failed. */
const failsOnce = (id: string, lines: Record<number, string>): Session => {
	let failed = false;
	return {
		id,
		async *stream(options?: object) {
			if (!failed) {
				failed = true;
				throw new Error("socket hang up");
			}
			for (const [line, text] of Object.entries(lines))
				yield* liveSession(id, Number(line), text).stream(options);
		},
	};
};

describe("the chat after a restart", () => {
	it("shows what was said before it, with nothing sent since", async () => {
		await you("s1", 1, "I moved to Austin.");
		await hq("s1", 3, "Noted.");
		expect(await shown(await call("GET", "stream", null))).toEqual([
			["e1_1", "I moved to Austin."],
			["e3_0", "Noted."],
		]);
	});

	it("carries on into the new session, and from a reader's place in it", async () => {
		await you("s1", 1, "I moved to Austin.");
		await hq("s1", 3, "Noted.");
		await settled("s1", 4);
		await you("s2", 1, "Lunch?");
		const live = liveSession("s2", 1, "Lunch?");
		expect((await shown(await call("GET", "stream", live))).map(([key]) => key)).toEqual([
			"e1_1",
			"e3_0",
			"e6_0",
		]);
		expect(await shown(await call("GET", "stream", live, { query: "?startIndex=5" }))).toEqual([
			["e6_0", "Lunch?"],
		]);
	});

	it("tells an open page to read the thread again, as its place in it no longer holds", async () => {
		await you("s1", 1, "I moved to Austin.");
		const before = await call("GET", "stream", liveSession("s1", 1, "I moved to Austin."));
		const after = await call("GET", "stream", null);
		expect(after.headers.get("x-bot-session")).not.toBe(before.headers.get("x-bot-session"));
	});

	it("shows the kept messages when a read fails, and the whole session once it can be read", async () => {
		await you("s1", 3, "I moved to Austin.");
		await you("s2", 1, "Lunch?");
		const lunch = liveSession("s2", 1, "Lunch?");
		const full = {
			id: "s1",
			async *stream(options?: object) {
				yield* liveSession("s1", 1, "Hello.").stream(options);
				yield* liveSession("s1", 3, "I moved to Austin.").stream(options);
			},
		};
		const failing = {
			id: "s1",
			async *stream(): AsyncGenerator<unknown> {
				throw new Error("socket hang up");
			},
		};
		const texts = async (response: Response) => (await shown(response)).map(([, text]) => text);

		const during = await call("GET", "stream", lunch, { past: failing });
		const after = await call("GET", "stream", lunch, { past: full });
		expect(after.headers.get("x-bot-session")).not.toBe(during.headers.get("x-bot-session"));
		expect(await texts(during)).toEqual(["I moved to Austin.", "Lunch?"]);
		expect(await texts(after)).toEqual(["Hello.", "I moved to Austin.", "Lunch?"]);
	});

	it("shows a whole ended session though its first read fails, with only some of it kept", async () => {
		await you("s1", 3, "I moved to Austin.");
		const past = failsOnce("s1", { 1: "Hello.", 3: "I moved to Austin." });
		expect(
			(await shown(await call("GET", "stream", null, { past }))).map(([, text]) => text),
		).toEqual(["Hello.", "I moved to Austin."]);
	});

	it("brings back questions and work, not only what was said", async () => {
		await you("s1", 1, "Set up a database.");
		await record("s1", 2, "call.requested", { callId: "c1", capability: { name: "assign_job" } });
		await record("s1", 3, "call.settled", { callId: "c1", outcome: "completed", output: {} });
		await record("s1", 4, "interaction.opened", {
			interactionId: "i1",
			request: { kind: "question", prompt: "Which page?" },
		});
		await record("s1", 5, "interaction.settled", { interactionId: "i1", outcome: "accepted" });
		await settled("s1", 6);
		const events = await sent(await call("GET", "stream", null));
		expect(events.map((event) => event.type)).toEqual([
			"turn.started",
			"delivery.consumed",
			"call.requested",
			"call.settled",
			"interaction.opened",
			"interaction.settled",
			"turn.settled",
		]);
	});

	it("says when the restart cut the work off, and not when it had ended", async () => {
		await you("s1", 1, "Hello.");
		await settled("s1", 4);
		await you("s2", 1, "Set up a database.");
		const events = await sent(await call("GET", "stream", null));
		expect(events.filter((event) => event.type === "thread.cut-off")).toHaveLength(1);
		expect(events.at(-1)).toMatchObject({ type: "thread.cut-off", key: "e7_0", cursor: 8 });
	});

	it("does not say so while the session can only not be reached", async () => {
		await you("s1", 1, "Set up a database.");
		await you("s2", 1, "Lunch?");
		const past = failsOnce("s1", { 1: "Set up a database." });
		const live = liveSession("s2", 1, "Lunch?");
		const events = await sent(await call("GET", "stream", live, { past }));
		expect(events.map((event) => event.type)).not.toContain("thread.cut-off");
	});

	it("keeps a result too long for the chat without its contents", async () => {
		await you("s1", 1, "Read the page.");
		await record("s1", 2, "call.settled", { callId: "c1", output: "x".repeat(60_000) });
		const { recordedEvents } = await import("../agent/lib/thread-record");
		expect((await recordedEvents("default", "desk", "s1")).at(-1)?.data).toEqual({
			callId: "c1",
			output: null,
		});
	});

	it("keeps only what was said where eve keeps the sessions", async () => {
		vi.stubEnv("VERCEL", "1");
		await you("s1", 1, "Hello.");
		await record("s1", 2, "call.requested", { callId: "c1", capability: { name: "bash" } });
		await hq("s1", 3, "Hi!");
		const { recordedEvents } = await import("../agent/lib/thread-record");
		expect((await recordedEvents("default", "desk", "s1")).map((event) => event.type)).toEqual([
			"delivery.consumed",
			"content.completed",
		]);
	});

	it("frees a busy room whose session is gone", async () => {
		await you("s1", 1, "Set up a database.");
		const { getRoomState } = await import("../agent/lib/roomstate");
		const { releaseLostRooms } = await import("../agent/lib/lost-rooms");
		await releaseLostRooms("default", () => ({
			stream: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(LOST) }) }),
		}));
		expect((await getRoomState("default", "desk"))?.active).toBe(false);
	});

	it("leaves a busy room alone while its session still runs", async () => {
		await you("s1", 1, "Set up a database.");
		const { getRoomState } = await import("../agent/lib/roomstate");
		const { releaseLostRooms } = await import("../agent/lib/lost-rooms");
		await releaseLostRooms("default", () => liveSession("s1", 1, "Set up a database."));
		expect((await getRoomState("default", "desk"))?.active).toBe(true);
	});

	it("is empty when nothing was kept", async () => {
		const rooms = await import("../agent/lib/roomstate");
		await rooms.noteSession("default", "desk", "s1");
		expect((await call("GET", "stream", null)).status).toBe(204);
	});
});

describe("a thread taken back to an earlier message", () => {
	it("carries on from that message, and still shows what came after it", async () => {
		await you("s1", 1, "I moved to Austin.");
		// Messages of the same millisecond count as one point to go back to.
		await new Promise((resolve) => setTimeout(resolve, 5));
		await you("s1", 3, "Actually, Dallas.");
		await settled("s1", 4);
		const eventAt = await saidAt("s1", "I moved to Austin.");
		const fork = await call("POST", "fork", null, { body: { eventAt } });
		expect(fork.status).toBe(200);
		await you("s2", 1, "Lunch?");

		const told = await toldTo("s2");
		expect(told).toContain("I moved to Austin.");
		expect(told).not.toContain("Dallas");
		const texts = (await shown(await call("GET", "stream", liveSession("s2", 1, "Lunch?")))).map(
			([, text]) => text,
		);
		expect(texts).toEqual(["I moved to Austin.", "Actually, Dallas.", "Lunch?"]);
	});

	it("goes back to the message that was picked, though its key has moved since", async () => {
		await you("s1", 1, "Hello.");
		await you("s2", 1, "Lunch?");
		await you("s2", 7, "Dinner?");
		await settled("s2", 8);
		const lunchAt = "2026-12-26T10:00:00.000Z";
		const live = {
			...liveSession("s2", 1, "Lunch?"),
			async *stream(options?: object) {
				yield* liveSession("s2", 1, "Lunch?", lunchAt).stream(options);
				yield* liveSession("s2", 7, "Dinner?").stream(options);
			},
		};
		const past = failsOnce("s1", { 1: "Hello.", 3: "How are you?", 9: "Thanks." });
		const onPage = await shown(await call("GET", "stream", live, { past }));
		expect(onPage).toContainEqual(["e3_0", "Lunch?"]);
		expect(await shown(await call("GET", "stream", live, { past }))).toContainEqual([
			"e11_0",
			"Lunch?",
		]);

		const fork = await call("POST", "fork", live, { body: { eventAt: lunchAt }, past });
		expect(fork.status).toBe(200);
		const told = await toldTo("s3");
		expect(told).toContain("Lunch?");
		expect(told).not.toContain("Dinner?");
	});

	it("keeps an earlier session that is no longer among the kept messages, though reading it fails once", async () => {
		await record("s1", 1, "turn.started", {});
		for (let n = 1; n <= 40; n += 1) await you("s2", n, `Message ${n}.`);
		await settled("s2", 41);
		const eventAt = "2026-12-26T10:00:00.000Z";
		const live = liveSession("s2", 1, "Lunch?", eventAt);
		const past = failsOnce("s1", { 1: "I am allergic to nuts." });
		expect((await call("POST", "fork", live, { body: { eventAt }, past })).status).toBe(200);
		expect(await toldTo("s3")).toContain("I am allergic to nuts.");
	});

	it("leaves out what it already went back past when it goes back again", async () => {
		const goBackTo = async (sessionId: string, text: string) => {
			const eventAt = await saidAt(sessionId, text);
			expect((await call("POST", "fork", null, { body: { eventAt } })).status).toBe(200);
		};
		const later = () => new Promise((resolve) => setTimeout(resolve, 5));
		await you("s1", 1, "I moved to Austin.");
		await later();
		await you("s1", 3, "Actually, Dallas.");
		await settled("s1", 4);
		await goBackTo("s1", "I moved to Austin.");
		await later();
		await you("s2", 1, "Lunch?");
		await later();
		await you("s2", 3, "Dinner?");
		await settled("s2", 4);
		await goBackTo("s2", "Lunch?");

		const told = await toldTo("s3");
		expect(told).toContain("I moved to Austin.");
		expect(told).toContain("Lunch?");
		expect(told).not.toContain("Dallas");
		expect(told).not.toContain("Dinner?");

		await later();
		await you("s3", 1, "Never mind.");
		await settled("s3", 2);
		await goBackTo("s1", "Actually, Dallas.");
		await later();
		await you("s4", 1, "Tacos?");
		await settled("s4", 2);
		await goBackTo("s4", "Tacos?");
		const toldOld = await toldTo("s5");
		expect(toldOld).toContain("Actually, Dallas.");
		expect(toldOld).toContain("Tacos?");
		expect(toldOld).not.toContain("Lunch?");
	});

	it("changes nothing when the message can't be found", async () => {
		await you("s1", 1, "Hello.");
		await settled("s1", 4);
		const body = { eventAt: "2020-01-01T00:00:00.000Z" };
		expect((await call("POST", "fork", null, { body })).status).toBe(404);
		const { getRoomState } = await import("../agent/lib/roomstate");
		expect((await getRoomState("default", "desk"))?.branches).toBeUndefined();
	});
});
