import { afterEach, describe, expect, it, vi } from "vitest";

import {
	sendMessage,
	resendMessage,
	answerRequest,
	branchRoom,
	startOver,
	retryReply,
	subscribeRoom,
	getRoomSnapshot,
	createRoomStore,
	roomStore,
} from "../src/console/room-store";

/**
 * A thread keeps up live when its room moves to another session (after a
 * branch, or once the server moved a stranded thread on): the reader that is
 * open on the old session, which will never carry the reply, is dropped and
 * the room is read again, so nobody has to refresh to see the answer.
 */

afterEach(() => vi.unstubAllGlobals());

/** A stream response for `session` that stays open until the request is aborted, like the real one between events. */
function openStream(session: string, signal: AbortSignal | undefined, aborted: string[]): Response {
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			signal?.addEventListener("abort", () => {
				aborted.push(session);
				controller.error(new DOMException("aborted", "AbortError"));
			});
		},
	});
	return new Response(body, { headers: { "x-bot-session": session } });
}

describe("shared room subscriptions", () => {
	it("shares one stream, isolates rooms and resumes only after the last reader leaves", async () => {
		const streams: string[] = [];
		const aborted: string[] = [];
		vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
			streams.push(url);
			return openStream(url, init.signal ?? undefined, aborted);
		});
		const store = roomStore("shared");
		expect(roomStore("shared")).toBe(store);
		const other = roomStore("other");
		const listener = vi.fn();
		const stopChat = subscribeRoom(store, () => undefined);
		const stopComputer = subscribeRoom(store, () => undefined);
		const stopOther = subscribeRoom(other, listener);
		expect(streams).toEqual([
			"/bot/v1/rooms/shared/stream?startIndex=0",
			"/bot/v1/rooms/other/stream?startIndex=0",
		]);
		stopChat();
		expect(aborted).toEqual([]);
		stopComputer();
		expect(aborted).toEqual([streams[0]]);
		expect(listener).not.toHaveBeenCalled();
		stopOther();
	});

	it("batches complete lines, preserves old snapshots and resumes without repeating an event", async () => {
		const urls: string[] = [];
		let write!: (line: string) => void;
		vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
			urls.push(url);
			return new Response(
				new ReadableStream<Uint8Array>({
					start(controller) {
						write = (line) => controller.enqueue(new TextEncoder().encode(line));
						init.signal?.addEventListener("abort", () =>
							controller.error(new DOMException("aborted", "AbortError")),
						);
					},
				}),
			);
		});
		const store = createRoomStore("desk");
		const listener = vi.fn();
		const stop = subscribeRoom(store, listener);
		const before = getRoomSnapshot(store);
		const line = (cursor: number, value: string) =>
			JSON.stringify({
				cursor,
				key: String(cursor),
				type: "content.completed",
				data: { kind: "text", value },
			}) + "\n";
		write(line(1, "first") + line(2, "second"));
		await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
		const snapshot = getRoomSnapshot(store);
		expect(snapshot.items).toHaveLength(2);
		expect(before.items).toEqual([]);
		write(line(3, "third").slice(0, -1));
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(getRoomSnapshot(store)).toBe(snapshot);
		expect(listener).toHaveBeenCalledTimes(1);
		stop();
		const leave = subscribeRoom(store, listener);
		await vi.waitFor(() => expect(urls.at(-1)).toBe("/bot/v1/rooms/desk/stream?startIndex=2"), {
			timeout: 3000,
		});
		write(line(2, "second") + "bad line\n" + line(3, "third"));
		await vi.waitFor(() => expect(getRoomSnapshot(store).items).toHaveLength(3));
		expect(snapshot.items).toHaveLength(2);
		leave();
	});
});

describe("following a room", () => {
	it("drops the old session's stream when a message lands in a new session", async () => {
		let current = "s1";
		const streams: string[] = [];
		const aborted: string[] = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string, init?: RequestInit) => {
				if (url.includes("/stream")) {
					streams.push(current);
					return openStream(current, init?.signal ?? undefined, aborted);
				}
				if (url.endsWith("/messages")) {
					// The server put this message into a new session (a branch, or a stranded thread moved on).
					current = "s2";
					return new Response(JSON.stringify({ room: "desk", sessionId: "s2" }), {
						headers: { "content-type": "application/json" },
					});
				}
				return new Response("{}");
			}),
		);
		const store = createRoomStore("desk");
		const stop = subscribeRoom(store, () => undefined);
		await vi.waitFor(() => expect(streams).toEqual(["s1"]));

		await sendMessage(store, "nothing");
		// The open reader on s1 is dropped and the room read again, now on s2.
		await vi.waitFor(() => expect(streams).toEqual(["s1", "s2"]));
		expect(aborted).toContain("s1");
		stop();
	});

	it("keeps reading when a message lands in a session the thread already runs to", async () => {
		const aborted: string[] = [];
		let streams = 0;
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string, init?: RequestInit) => {
				if (url.includes("/stream")) {
					streams += 1;
					return openStream("s1 s2", init?.signal ?? undefined, aborted);
				}
				return new Response(JSON.stringify({ room: "desk", sessionId: "s2" }));
			}),
		);
		const store = createRoomStore("desk");
		const stop = subscribeRoom(store, () => undefined);
		await vi.waitFor(() => expect(streams).toBe(1));
		await sendMessage(store, "hello");
		expect(aborted).toEqual([]);
		expect(streams).toBe(1);
		stop();
	});

	it("keeps a message that could not be sent, and sends it again on request", async () => {
		let online = false;
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string) => {
				if (url.includes("/stream")) return new Response(null, { status: 204 });
				if (!online) throw new TypeError("Failed to fetch");
				return new Response(JSON.stringify({ room: "desk", sessionId: "s1" }));
			}),
		);
		const store = createRoomStore("desk");
		await sendMessage(store, "hello");
		await vi.waitFor(() =>
			expect(getRoomSnapshot(store).unsent).toEqual([{ message: "hello", reason: null }]),
		);
		online = true;
		await resendMessage(store, getRoomSnapshot(store).unsent[0]!);
		await vi.waitFor(() => expect(getRoomSnapshot(store).unsent).toEqual([]));
		expect(getRoomSnapshot(store).optimistic).toEqual(["hello"]);
	});

	it("says in plain words why an answer, a start over or a step back failed", async () => {
		let online = false;
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				if (!online) throw new TypeError("Failed to fetch");
				return new Response(JSON.stringify({ error: "ECONNRESET at eve" }), { status: 500 });
			}),
		);
		const store = createRoomStore("desk");
		const shown = () =>
			getRoomSnapshot(store).items.flatMap((item) =>
				item.kind === "notice" ? [[item.label, item.detail]] : [],
			);
		const offline = "Check your connection and try again.";
		await answerRequest(store, "r1", "approve", "");
		await startOver(store);
		await branchRoom(store, "2026-10-15T10:00:00.000Z");
		await vi.waitFor(() =>
			expect(shown()).toEqual([
				["Answer not sent", offline],
				["Could not start over", offline],
				["Could not go back to that message", offline],
			]),
		);

		online = true;
		await startOver(store);
		await vi.waitFor(() =>
			expect(shown().at(-1)).toEqual([
				"Could not start over",
				"Something went wrong. Try again in a moment.",
			]),
		);
	});

	it("says so when the message to go back to can't be found", async () => {
		const error = "That message can't be found any more. Nothing was changed.";
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(JSON.stringify({ error }), { status: 404 })),
		);
		const store = createRoomStore("desk");
		expect(await branchRoom(store, "2026-10-15T10:00:00.000Z")).toBe(false);
		await vi.waitFor(() =>
			expect(getRoomSnapshot(store).items).toMatchObject([
				{ label: "Could not go back to that message", detail: error },
			]),
		);
	});

	it("shows an answer the app started in a chat nobody has written in", async () => {
		vi.useFakeTimers();
		try {
			let started = false;
			const reply = {
				key: "e1",
				cursor: 1,
				type: "content.completed",
				data: { kind: "text", value: "Done.", phase: "reply" },
			};
			vi.stubGlobal(
				"fetch",
				vi.fn(async () =>
					started
						? new Response(`${JSON.stringify(reply)}\n`, { headers: { "x-bot-session": "s1" } })
						: new Response(null, { status: 204 }),
				),
			);
			const store = createRoomStore("bot-bot_1");
			const stop = subscribeRoom(store, () => undefined);
			await vi.advanceTimersByTimeAsync(10_000);
			expect(getRoomSnapshot(store)).toMatchObject({ loaded: true, items: [] });
			started = true;
			await vi.advanceTimersByTimeAsync(3_000);
			expect(getRoomSnapshot(store).items).toMatchObject([{ kind: "bot", text: "Done." }]);
			stop();
		} finally {
			vi.useRealTimers();
		}
	});

	it("asks for the message again when no reply ever starts", async () => {
		vi.useFakeTimers();
		try {
			vi.stubGlobal(
				"fetch",
				vi.fn(async (url: string) =>
					url.includes("/stream")
						? new Response(null, { status: 204 })
						: new Response(JSON.stringify({ room: "desk", sessionId: "s1" })),
				),
			);
			const store = createRoomStore("desk");
			await sendMessage(store, "hello");
			await vi.advanceTimersByTimeAsync(25_000);
			expect(getRoomSnapshot(store).items).toMatchObject([
				{ label: "No reply", detail: "Send your message again." },
			]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("keeps a message waiting, without an error, while the Bot is still working", async () => {
		vi.useFakeTimers();
		try {
			vi.stubGlobal(
				"fetch",
				vi.fn(async (url: string, init?: RequestInit) => {
					if (url.includes("/stream")) return openStream("s1", init?.signal ?? undefined, []);
					if (url.endsWith("/recover")) return new Response("{}", { status: 409 });
					return new Response(JSON.stringify({ room: "desk", sessionId: "s1" }));
				}),
			);
			const store = createRoomStore("desk");
			await sendMessage(store, "hello");
			await vi.advanceTimersByTimeAsync(10 * 60_000);
			expect(getRoomSnapshot(store)).toMatchObject({ optimistic: ["hello"], items: [] });
		} finally {
			vi.useRealTimers();
		}
	});

	it("says no reply came when a restarted thread stays silent too", async () => {
		vi.useFakeTimers();
		try {
			vi.stubGlobal(
				"fetch",
				vi.fn(async (url: string, init?: RequestInit) =>
					url.includes("/stream")
						? openStream("s1", init?.signal ?? undefined, [])
						: new Response(JSON.stringify({ room: "desk", sessionId: "s1" })),
				),
			);
			const store = createRoomStore("desk");
			await sendMessage(store, "hello");
			await vi.advanceTimersByTimeAsync(110_000);
			expect(getRoomSnapshot(store)).toMatchObject({
				optimistic: [],
				items: [{ label: "Thread restarted" }, { label: "No reply" }],
			});
		} finally {
			vi.useRealTimers();
		}
	});

	it.each([
		{
			label: "Connection problem",
			message: "Gateway request timed out: Cannot connect to API",
		},
		{
			label: "Too many requests right now",
			message: "GatewayRateLimitError: Rate limit exceeded for deepseek/deepseek-v3.1",
		},
		{
			label: "Too many requests right now",
			message: "AI Gateway rate-limited the request.",
		},
	])("sends a message again in place of the one left unanswered: $label", async (failure) => {
		const line = (index: number, type: string, data: object) =>
			`${JSON.stringify({ key: `e1_${index}`, meta: { at: `2026-12-24T02:40:0${index}.000Z` }, cursor: index, type, data })}\n`;
		const consumed = { parts: [{ kind: "text", text: "hello" }] };
		const lost = {
			outcome: "failed",
			error: { message: failure.message },
		};
		let lines = line(1, "delivery.consumed", consumed) + line(2, "turn.settled", lost);
		const sent: unknown[] = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string, init?: RequestInit) => {
				if (url.includes("/stream")) {
					const body = lines;
					lines = "";
					return new Response(body, { headers: { "x-bot-session": "s1" } });
				}
				sent.push(JSON.parse(String(init?.body)));
				lines = line(3, "delivery.consumed", consumed);
				return new Response(JSON.stringify({ room: "desk", sessionId: "s1" }));
			}),
		);
		const store = createRoomStore("desk");
		const stop = subscribeRoom(store, () => undefined);
		await vi.waitFor(() =>
			expect(getRoomSnapshot(store).items).toMatchObject([
				{ kind: "you", text: "hello" },
				{ label: failure.label, resend: "hello" },
			]),
		);
		await retryReply(store, "hello");
		await vi.waitFor(() =>
			expect(getRoomSnapshot(store).items).toMatchObject([{ kind: "you", key: "e1_3" }]),
		);
		expect(sent).toEqual([{ message: "hello" }]);
		expect(getRoomSnapshot(store).optimistic).toEqual([]);
		stop();
	});

	it("leaves out a Bot's remarks while it waits for a job, but never a reply or an answer to a person", async () => {
		const consumed = (text: string) => ["delivery.consumed", { parts: [{ kind: "text", text }] }];
		const said = (value: string, phase: string) => [
			"content.completed",
			{ kind: "text", value, phase },
		];
		const run = [
			"call.requested",
			{ callId: "c1", capability: { kind: "tool", name: "run_job" }, input: {} },
		];
		const events = [
			consumed('Job job_1 is due: "Notes". Run it now with run_job.'),
			said("I'll run that job now.", "narration"),
			said("I couldn't start it.", "reply"),
			consumed("Try it now"),
			said("Starting.", "narration"),
			run,
			said("Still running.", "narration"),
			consumed("How is it going?"),
			said("Half done.", "narration"),
			[
				"call.settled",
				{ callId: "c1", outcome: "completed", output: { jobId: "job_1", ran: true } },
			],
			said("Here are the notes.", "reply"),
		];
		const lines = events.map(
			([type, data], index) =>
				`${JSON.stringify({ key: `e${index}`, cursor: index + 1, type, data })}\n`,
		);
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init?: RequestInit) => {
				const body = new ReadableStream<Uint8Array>({
					start(controller) {
						controller.enqueue(new TextEncoder().encode(lines.join("")));
						init?.signal?.addEventListener("abort", () => controller.close());
					},
				});
				return new Response(body, { headers: { "x-bot-session": "s1" } });
			}),
		);
		const store = createRoomStore("bot-bot_1");
		const stop = subscribeRoom(store, () => undefined);
		const replies = () =>
			getRoomSnapshot(store).items.flatMap((item) => (item.kind === "bot" ? [item.text] : []));
		await vi.waitFor(() =>
			expect(replies()).toEqual([
				"I couldn't start it.",
				"Starting.",
				"Half done.",
				"Here are the notes.",
			]),
		);
		expect(getRoomSnapshot(store).liveLabel).toBeNull();
		stop();
	});

	it("keeps the open stream when the message lands in the session being read", async () => {
		const streams: string[] = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string, init?: RequestInit) => {
				if (url.includes("/stream")) {
					streams.push("s1");
					return openStream("s1", init?.signal ?? undefined, []);
				}
				return new Response(JSON.stringify({ room: "desk", sessionId: "s1" }), {
					headers: { "content-type": "application/json" },
				});
			}),
		);
		const store = createRoomStore("desk");
		const stop = subscribeRoom(store, () => undefined);
		await vi.waitFor(() => expect(streams).toEqual(["s1"]));
		await sendMessage(store, "yo");
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(streams).toEqual(["s1"]);
		stop();
	});
});
