import { afterEach, describe, expect, it, vi } from "vitest";

import {
	sendMessage,
	resendMessage,
	answerRequest,
	branchRoom,
	startOver,
	retryReply,
	subscribeRoom,
	getRoomState,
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

describe("a thread a restart cut off", () => {
	it("stops thinking, closes the open question and says what happened", async () => {
		const events = [
			{ type: "turn.started" },
			{
				type: "interaction.opened",
				data: {
					interactionId: "i1",
					subject: {},
					request: { kind: "question", prompt: "Which page?" },
				},
			},
			{ type: "thread.cut-off", data: {} },
		];
		const lines = events.map((event, index) =>
			JSON.stringify({ ...event, key: `e${index}_0`, cursor: index + 1 }),
		);
		vi.stubGlobal("fetch", async () => new Response(`${lines.join("\n")}\n`));
		const store = createRoomStore("desk");
		const stop = subscribeRoom(store, () => undefined);
		await vi.waitFor(() => expect(getRoomState(store).items).toHaveLength(2));
		stop();
		const state = getRoomState(store);
		expect(state.live).toBe(false);
		expect(state.resolutions.get("i1")?.outcome).toBe("ignored");
		expect(state.items.at(-1)).toMatchObject({
			kind: "notice",
			label: "Stopped by a restart",
		});
	});
});

describe("a thread's history", () => {
	const line = (event: object) => new TextEncoder().encode(`${JSON.stringify(event)}\n`);

	it("counts as loaded only once all of it has arrived", async () => {
		let stream!: ReadableStreamDefaultController<Uint8Array>;
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				stream = controller;
			},
		});
		vi.stubGlobal("fetch", async () => new Response(body, { headers: { "x-bot-session": "s1" } }));
		const store = createRoomStore("desk");
		const stop = subscribeRoom(store, () => undefined);
		stream.enqueue(line({ type: "thread.cut-off", data: {}, key: "e0_0", cursor: 1 }));
		await vi.waitFor(() => expect(getRoomState(store).items).toHaveLength(1));
		expect(getRoomState(store).loaded).toBe(false);
		stream.enqueue(line({ type: "thread.caught-up" }));
		await vi.waitFor(() => expect(getRoomState(store).loaded).toBe(true));
		expect(getRoomState(store).items).toHaveLength(1);
		stop();
	});

	it("counts as loaded when the stream of a finished thread ends", async () => {
		const events = line({ type: "thread.cut-off", data: {}, key: "e0_0", cursor: 1 });
		vi.stubGlobal("fetch", async () => new Response(events));
		const store = createRoomStore("desk");
		const stop = subscribeRoom(store, () => undefined);
		await vi.waitFor(() => expect(getRoomState(store).loaded).toBe(true));
		expect(getRoomState(store).items).toHaveLength(1);
		stop();
	});
});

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
		const before = getRoomState(store);
		const line = (cursor: number, value: string) =>
			JSON.stringify({
				cursor,
				key: String(cursor),
				type: "content.completed",
				data: { kind: "text", value },
			}) + "\n";
		write(line(1, "first") + line(2, "second"));
		await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
		const snapshot = getRoomState(store);
		expect(snapshot.items).toHaveLength(2);
		expect(before.items).toEqual([]);
		write(line(3, "third").slice(0, -1));
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(getRoomState(store)).toBe(snapshot);
		expect(listener).toHaveBeenCalledTimes(1);
		stop();
		const leave = subscribeRoom(store, listener);
		await vi.waitFor(() => expect(urls.at(-1)).toBe("/bot/v1/rooms/desk/stream?startIndex=2"), {
			timeout: 3000,
		});
		write(line(2, "second") + "bad line\n" + line(3, "third"));
		await vi.waitFor(() => expect(getRoomState(store).items).toHaveLength(3));
		expect(snapshot.items).toHaveLength(2);
		leave();
	});
});

describe("following a room", () => {
	it("reconnects at once when someone comes back during a reconnect delay", async () => {
		vi.useFakeTimers();
		try {
			const fetchStream = vi.fn(
				async () => new Response("", { headers: { "x-bot-session": "s1" } }),
			);
			vi.stubGlobal("fetch", fetchStream);
			const store = createRoomStore("desk");
			const leave = subscribeRoom(store, () => undefined);
			await vi.advanceTimersByTimeAsync(80_000);
			leave();
			await vi.advanceTimersByTimeAsync(1_000);
			const connections = fetchStream.mock.calls.length;
			const stop = subscribeRoom(store, () => undefined);
			await vi.advanceTimersByTimeAsync(0);
			expect(fetchStream).toHaveBeenCalledTimes(connections + 1);
			stop();
		} finally {
			vi.useRealTimers();
		}
	});

	it("publishes complete sends immediately and batches notifications even when requests fail out of order", async () => {
		const store = createRoomStore("desk");
		let failFirst!: (error: Error) => void;
		const firstRequest = new Promise<Response>((_, reject) => {
			failFirst = reject;
		});
		vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
			if (url.includes("/stream"))
				return Promise.resolve(openStream("s1", init.signal ?? undefined, []));
			return JSON.parse(String(init.body)).message === "first"
				? firstRequest
				: Promise.reject(new TypeError("offline"));
		});
		const listener = vi.fn();
		const stop = subscribeRoom(store, listener);
		const initial = getRoomState(store);
		const first = sendMessage(store, "first");
		const afterFirst = getRoomState(store);
		expect(afterFirst).toMatchObject({
			loaded: true,
			terminal: false,
			optimistic: [{ message: "first" }],
		});
		const second = sendMessage(store, "second");
		expect(listener).not.toHaveBeenCalled();
		expect(getRoomState(store).optimistic).toMatchObject([
			{ message: "first" },
			{ message: "second" },
		]);
		await Promise.resolve();
		expect(listener).toHaveBeenCalledTimes(1);
		await second;
		expect(getRoomState(store)).toMatchObject({
			optimistic: [{ message: "first" }],
			unsent: [{ message: "second" }],
		});
		failFirst(new TypeError("offline"));
		await first;
		expect(getRoomState(store)).toMatchObject({
			optimistic: [],
			unsent: [{ message: "second" }, { message: "first" }],
		});
		expect(initial.optimistic).toEqual([]);
		expect(afterFirst.optimistic).toMatchObject([{ message: "first" }]);
		stop();
	});

	it.each([false, true])(
		"keeps the previous transcript until the new session has a complete event (switch away: %s)",
		async (switchAway) => {
			const store = createRoomStore("desk");
			let session = "s1";
			const streams: string[] = [];
			let write!: (line: string) => void;
			vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
				if (!url.includes("/stream")) {
					session = "s2";
					return Response.json({ sessionId: session });
				}
				streams.push(url);
				return new Response(
					new ReadableStream<Uint8Array>({
						start(controller) {
							write = (line) => controller.enqueue(new TextEncoder().encode(line));
							init.signal?.addEventListener("abort", () =>
								controller.error(new DOMException("aborted", "AbortError")),
							);
						},
					}),
					{ headers: { "x-bot-session": session } },
				);
			});
			let stop = subscribeRoom(store, () => undefined);
			const line = (value: string) =>
				JSON.stringify({
					key: "same",
					cursor: 1,
					type: "content.completed",
					data: { kind: "text", value },
				});
			write(line("old") + "\n");
			await vi.waitFor(() => expect(getRoomState(store).items).toMatchObject([{ text: "old" }]));
			expect(store.cursor).toBe(1);
			await sendMessage(store, "hello");
			const before = getRoomState(store);
			expect(before.items).toMatchObject([{ text: "old" }]);
			write(line("new"));
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(getRoomState(store)).toBe(before);
			expect(store.cursor).toBeNull();
			if (switchAway) {
				stop();
				stop = subscribeRoom(store, () => undefined);
				await vi.waitFor(() => expect(streams).toHaveLength(3));
				expect(streams.at(-1)).toBe("/bot/v1/rooms/desk/stream?startIndex=0");
				expect(getRoomState(store)).toBe(before);
				write(line("new"));
			}
			write(
				"\n" +
					JSON.stringify({
						key: "ack",
						cursor: 2,
						type: "delivery.consumed",
						data: { parts: [{ kind: "text", text: "hello" }] },
					}) +
					"\n",
			);
			await vi.waitFor(() =>
				expect(getRoomState(store).items).toMatchObject([{ text: "new" }, { text: "hello" }]),
			);
			expect(getRoomState(store).optimistic).toEqual([]);
			expect(store.cursor).toBe(2);
			expect(before.items).toMatchObject([{ text: "old" }]);
			stop();
		},
	);

	it.each([200, 204])("accepts an empty replacement stream with status %s", async (status) => {
		vi.useFakeTimers();
		let reads = 0;
		vi.stubGlobal("fetch", async () => {
			reads++;
			if (reads === 1) {
				const event = {
					key: "old",
					cursor: 1,
					type: "content.completed",
					data: { kind: "text", value: "old" },
				};
				return new Response(JSON.stringify(event) + "\n", { headers: { "x-bot-session": "old" } });
			}
			if (reads === 2) return new Response("", { headers: { "x-bot-session": "new" } });
			return new Response(status === 204 ? null : "", {
				status,
				headers: { "x-bot-session": "new" },
			});
		});
		const store = createRoomStore("desk");
		const stop = subscribeRoom(store, () => undefined);
		try {
			await vi.advanceTimersByTimeAsync(0);
			expect(store.cursor).toBe(1);
			await vi.advanceTimersByTimeAsync(600);
			expect(reads).toBe(3);
			expect(store.cursor).toBe(0);
			expect(getRoomState(store)).toMatchObject({ loaded: true, items: [] });
		} finally {
			stop();
			vi.useRealTimers();
		}
	});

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

	it("keeps the time a message was sent when it fails later, and uses a new one when sent again", async () => {
		vi.useFakeTimers({ now: new Date("2026-01-01T13:19:00.000Z") });
		try {
			vi.stubGlobal("fetch", async () => {
				await new Promise((resolve) => setTimeout(resolve, 60_000));
				throw new TypeError("offline");
			});
			const store = createRoomStore("desk");
			const send = sendMessage(store, "hello");
			const at = "2026-01-01T13:19:00.000Z";
			expect(getRoomState(store).optimistic).toMatchObject([{ message: "hello", at }]);
			await vi.advanceTimersByTimeAsync(60_000);
			await send;
			expect(getRoomState(store).unsent).toEqual([{ message: "hello", at, reason: null }]);
			void resendMessage(store, getRoomState(store).unsent[0]!);
			expect(getRoomState(store).optimistic).toMatchObject([
				{ message: "hello", at: "2026-01-01T13:20:00.000Z" },
			]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("keeps a message that could not be sent, and sends it again on request", async () => {
		let online = false;
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string, init: RequestInit) => {
				if (url.includes("/stream")) return openStream("s1", init.signal ?? undefined, []);
				if (!online) throw new TypeError("Failed to fetch");
				return new Response(JSON.stringify({ room: "desk", sessionId: "s1" }));
			}),
		);
		const store = createRoomStore("desk");
		const stop = subscribeRoom(store, () => undefined);
		await sendMessage(store, "hello");
		await vi.waitFor(() =>
			expect(getRoomState(store).unsent).toMatchObject([{ message: "hello", reason: null }]),
		);
		online = true;
		const failed = getRoomState(store);
		const retry = resendMessage(store, failed.unsent[0]!);
		expect(getRoomState(store)).toMatchObject({ unsent: [], optimistic: [{ message: "hello" }] });
		expect(failed.unsent).toHaveLength(1);
		await retry;
		await vi.waitFor(() => expect(getRoomState(store).unsent).toEqual([]));
		expect(getRoomState(store).optimistic).toMatchObject([{ message: "hello" }]);
		stop();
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
			getRoomState(store).items.flatMap((item) =>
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
			expect(getRoomState(store).items).toMatchObject([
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
			expect(getRoomState(store)).toMatchObject({ loaded: true, items: [] });
			started = true;
			await vi.advanceTimersByTimeAsync(3_000);
			expect(getRoomState(store).items).toMatchObject([{ kind: "bot", text: "Done." }]);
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
			expect(getRoomState(store).items).toMatchObject([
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
			expect(getRoomState(store)).toMatchObject({ optimistic: [{ message: "hello" }], items: [] });
		} finally {
			vi.useRealTimers();
		}
	});

	it.each([false, true])(
		"shows history once after 50 seconds without an acknowledgement (session changed: %s)",
		async (changed) => {
			vi.useFakeTimers();
			const history =
				JSON.stringify({
					type: "content.completed",
					key: "old",
					cursor: 1,
					data: { kind: "text", value: "Original reply" },
				}) + "\n";
			const ack =
				JSON.stringify({
					type: "delivery.consumed",
					key: "ack",
					cursor: 2,
					data: { parts: [{ kind: "text", text: "hello" }] },
				}) + "\n";
			let session = "original";
			vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
				if (url.endsWith("/messages")) {
					if (changed) session = "replacement";
					return Response.json({ sessionId: session });
				}
				if (url.endsWith("/recover")) {
					session = "recovered";
					return Response.json({});
				}
				const lines =
					session === "replacement" ? "\n" : history + (session === "recovered" ? ack : "");
				const body = new ReadableStream<Uint8Array>({
					start(controller) {
						controller.enqueue(new TextEncoder().encode(lines));
						init.signal?.addEventListener("abort", () => controller.close());
					},
				});
				return new Response(body, { headers: { "x-bot-session": session } });
			});
			const store = createRoomStore("desk");
			const stop = subscribeRoom(store, () => undefined);
			try {
				await vi.advanceTimersByTimeAsync(0);
				await sendMessage(store, "hello");
				const renderKey = getRoomState(store).optimistic[0]!.renderKey;
				await vi.advanceTimersByTimeAsync(49_999);
				expect(store.cursor).toBe(changed ? null : 1);
				expect(getRoomState(store).items).toMatchObject([{ key: "old" }]);
				await vi.advanceTimersByTimeAsync(1);
				const state = getRoomState(store);
				expect(session).toBe("recovered");
				expect(state.items.filter((item) => item.key === "old")).toHaveLength(1);
				expect(state.items.at(-1)).toMatchObject({ kind: "you", text: "hello", renderKey });
				expect(state.optimistic).toEqual([]);
				expect(store.cursor).toBe(2);
			} finally {
				stop();
				vi.useRealTimers();
			}
		},
	);

	it('recovers each send independently when "yes" gets stuck twice', async () => {
		vi.useFakeTimers();
		let recoveries = 0;
		vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
			if (url.endsWith("/recover")) recoveries++;
			if (!url.includes("/stream")) return Response.json({});
			const body = new ReadableStream<Uint8Array>({
				start(controller) {
					if (recoveries > 0) {
						const ack = {
							type: "delivery.consumed",
							key: `ack-${recoveries}`,
							cursor: recoveries,
							data: { parts: [{ kind: "text", text: "yes" }] },
						};
						controller.enqueue(new TextEncoder().encode(JSON.stringify(ack) + "\n"));
					}
					init.signal?.addEventListener("abort", () => controller.close());
				},
			});
			return new Response(body);
		});
		const store = createRoomStore("desk");
		const stop = subscribeRoom(store, () => undefined);
		try {
			for (const attempt of [1, 2]) {
				await sendMessage(store, "yes");
				await vi.advanceTimersByTimeAsync(50_000);
				expect(recoveries).toBe(attempt);
				const state = getRoomState(store);
				expect(state.optimistic).toEqual([]);
				expect(state.items.at(-1)).toMatchObject({ kind: "you", text: "yes" });
			}
		} finally {
			stop();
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
			expect(getRoomState(store)).toMatchObject({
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
			expect(getRoomState(store).items).toMatchObject([
				{ kind: "you", text: "hello" },
				{ label: failure.label, resend: "hello" },
			]),
		);
		await retryReply(store, "hello");
		await vi.waitFor(() =>
			expect(getRoomState(store).items).toMatchObject([{ kind: "you", key: "e1_3" }]),
		);
		expect(sent).toEqual([{ message: "hello" }]);
		expect(getRoomState(store).optimistic).toEqual([]);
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
			getRoomState(store).items.flatMap((item) => (item.kind === "bot" ? [item.text] : []));
		await vi.waitFor(() =>
			expect(replies()).toEqual([
				"I couldn't start it.",
				"Starting.",
				"Half done.",
				"Here are the notes.",
			]),
		);
		expect(getRoomState(store).liveLabel).toBeNull();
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
