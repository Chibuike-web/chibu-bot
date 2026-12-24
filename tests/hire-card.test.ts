import { afterEach, describe, expect, it, vi } from "vitest";

import { RoomStore } from "../src/console/room-store";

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
	const store = new RoomStore("desk");
	const stop = store.subscribe(() => undefined);
	await vi.waitFor(() => expect(store.getSnapshot().offers.size).toBe(1));
	stop();
	const { items, offers } = store.getSnapshot();
	return { kinds: items.map((item) => item.kind), offer: offers.get("call_1") };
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
