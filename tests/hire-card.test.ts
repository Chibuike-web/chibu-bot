import { afterEach, describe, expect, it, vi } from "vitest";

import {
	sendMessage,
	tickOffer,
	subscribeRoom,
	getRoomState,
	createRoomStore,
} from "../src/console/room-store";

/** The card in the thread follows the hire_bot call, and never stays open once nobody can answer it. */

afterEach(() => vi.unstubAllGlobals());

type Event = { type: string; data: Record<string, unknown> };

const card = (state: string): Event => ({
	type: "call.progress",
	data: {
		callId: "call_1",
		output: { message: "Here's Wren.", bots: [{ id: "bot_w", name: "Wren", hire: { state } }] },
	},
});
const OPEN: Event[] = [
	{
		type: "call.requested",
		data: { callId: "call_1", capability: { kind: "tool", name: "hire_bot" }, input: {} },
	},
	card("picked"),
	{
		type: "interaction.opened",
		data: {
			interactionId: "ask_1",
			subject: { callId: "call_1" },
			request: { kind: "question", prompt: "Here's Wren.", options: [] },
		},
	},
];
const settled = (output: unknown): Event => ({
	type: "call.settled",
	data: { callId: "call_1", outcome: "completed", output },
});

async function read(events: Event[]) {
	const lines = events.map((event, index) =>
		JSON.stringify({ ...event, key: `e${index}`, cursor: index + 1 }),
	);
	let served = false;
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => {
			if (served) return new Response(null, { status: 204 });
			served = true;
			return new Response(`${lines.join("\n")}\n`, { headers: { "x-bot-session": "s1" } });
		}),
	);
	const store = createRoomStore("desk");
	const stop = subscribeRoom(store, () => undefined);
	await vi.waitFor(() => expect(getRoomState(store).offers.size).toBe(1));
	stop();
	const { items, offers } = getRoomState(store);
	return { kinds: items.map((item) => item.kind), offer: offers.get("call_1"), store };
}

describe("the hire card", () => {
	it("shows one card, answered by the question behind it", async () => {
		const { kinds, offer } = await read(OPEN);
		expect(kinds).toEqual(["offer"]);
		expect(offer).toMatchObject({ outcome: "open", requestId: "ask_1" });
	});

	it("shows who joined under HQ's reply", async () => {
		const { kinds, offer } = await read([
			...OPEN,
			card("done"),
			settled({ hired: ["Wren"] }),
			{ type: "turn.settled", data: { outcome: "completed" } },
		]);
		expect(kinds).toEqual(["offer", "joined"]);
		expect(offer?.outcome).toBe("joined");
	});

	it("closes as declined after Not now, and makes way for a new card after a change", async () => {
		const declined = await read([...OPEN, settled({ hired: [], declined: ["Wren"] })]);
		expect(declined.offer?.outcome).toBe("declined");
		const changed = await read([...OPEN, settled({ hired: [], reply: "twice a day" })]);
		expect(changed.offer?.outcome).toBe("replaced");
	});

	it("doesn't stay open when its conversation ends", async () => {
		const { offer } = await read([...OPEN, { type: "session.ended", data: { outcome: "failed" } }]);
		expect(offer?.outcome).toBe("replaced");
	});
});

describe("a yes typed under a card for several Bots", () => {
	const TEAM: Event[] = OPEN.map((event) =>
		event.type === "call.progress"
			? {
					type: "call.progress",
					data: {
						callId: "call_1",
						output: {
							message: "Here they are.",
							bots: [
								{ id: "bot_w", name: "Wren", hire: { state: "picked" } },
								{ id: "bot_j", name: "Juno", hire: { state: "picked" } },
							],
						},
					},
				}
			: event,
	);

	/** Unticks `botIds`, types `message`, and gives back what was sent to the server. */
	async function type(message: string, ...botIds: string[]) {
		const { store } = await read(TEAM);
		for (const botId of botIds) tickOffer(store, "call_1", botId, false);
		const sent = vi.fn(async (_url: string, _init: RequestInit) => Response.json({}));
		vi.stubGlobal("fetch", sent);
		await sendMessage(store, message);
		const posts = sent.mock.calls
			.filter(([, init]) => init?.method === "POST")
			.map(([url, init]) => [url.split("/").at(-1), JSON.parse(String(init.body))]);
		return { posts, unsent: getRoomState(store).unsent };
	}

	it.each(["yes", "hire her", "hire Juno"])(
		"hires only the ticked Bot after %j",
		async (message) => {
			const { posts } = await type(message, "bot_w");
			expect(posts).toEqual([
				["respond", { responses: [{ requestId: "ask_1", optionId: "hire", text: "bot_j" }] }],
			]);
		},
	);

	it("goes out as typed when every Bot is ticked, or when it asks for something else", async () => {
		expect((await type("yes")).posts).toEqual([["messages", { message: "yes" }]]);
		expect((await type("hire both", "bot_w")).posts).toEqual([
			["messages", { message: "hire both" }],
		]);
	});

	it("hires nobody when no Bot is ticked, and says what to do", async () => {
		const { posts, unsent } = await type("yes", "bot_w", "bot_j");
		expect(posts).toEqual([]);
		expect(unsent).toMatchObject([
			{ message: "yes", reason: "Tick the Bots you want to hire first." },
		]);
	});
});
