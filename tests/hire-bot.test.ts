import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Offer } from "../agent/lib/offer";

/** HQ creates a Bot only after a yes on its card, whatever the model asks for. */

vi.mock("../agent/lib/intro", () => ({ writeIntro: vi.fn(async () => undefined) }));
vi.mock("../agent/lib/turn-tools", () => ({ turnCapabilities: { get: () => ({ roster: true }) } }));

type Answer = { status: string; optionId?: string; text?: string };
type Result = {
	hired: string[];
	declined?: string[];
	reply?: string;
	note: string;
};

const WORKSPACE = "default";
const draft = (name: string) => ({
	name,
	title: "Inbox triage",
	summary: "Sorts your customer emails.",
	role: "Sorts customer emails",
	persona: "Warm and brief. Never sends anything alone.",
	details: [],
});

beforeEach(() => {
	turn = "turn_0";
	vi.resetModules();
	vi.stubEnv("BOT_STORE", "memory");
});

/** Runs the tool, giving `answers` in turn. An answer can read the card it is answering. */
let turn = "turn_0";
async function offer(names: string[], ...answers: ((card: Offer) => Answer | Promise<Answer>)[]) {
	const { default: dynamicTool } = await import("../agent/tools/hire_bot");
	// eve does not export how it resolves a dynamic tool, so it is read by the symbol `defineDynamic` keeps it under.
	const tool = (dynamicTool as unknown as Record<symbol, () => { execute: Function }>)[
		Symbol.for("eve.dynamic")
	]!();
	const cards: Offer[] = [];
	const asked: { prompt: string; options: { id: string; label: string }[] }[] = [];
	const ctx = {
		session: {
			id: "sess",
			turn: { id: turn, sequence: 0 },
			auth: {
				current: { principalId: "op", attributes: { workspaceId: WORKSPACE, room: "desk" } },
				initiator: null,
			},
		},
		ask: async (question: (typeof asked)[number]) => {
			asked.push(question);
			const answer = answers.shift();
			const card = cards.at(-1);
			if (answer === undefined || card === undefined) throw new Error("asked once too often");
			return answer(card);
		},
	};
	const run = tool.execute({ message: "Here they are.", bots: names.map(draft) }, ctx);
	for (;;) {
		const next = (await run.next()) as { done: boolean; value: unknown };
		if (next.done) return { result: next.value as Result, cards, asked };
		cards.push(next.value as Offer);
	}
}

async function team() {
	const { listBots } = await import("../agent/lib/bots");
	return (await listBots(WORKSPACE)).map((bot) => bot.name);
}

const type = (text: string) => () => ({ status: "answered", text });
const press = (optionId: string) => () => ({ status: "answered", optionId });

describe("hire_bot", () => {
	it("creates nobody while the card waits, and the Bot it showed after Hire", async () => {
		const { result, cards } = await offer(["Wren"], async () => {
			expect(await team()).not.toContain("Wren");
			return { status: "answered", optionId: "hire" };
		});
		expect(result.hired).toEqual(["Wren"]);
		const { findBot } = await import("../agent/lib/bots");
		expect((await findBot(WORKSPACE, "Wren"))?.id).toBe(cards[0]?.bots[0]?.id);
	});

	it("takes a typed yes", async () => {
		const { result } = await offer(["Wren"], type("yes, hire them"));
		expect(result.hired).toEqual(["Wren"]);
	});

	it.each([
		["Not now", press("skip")],
		["a change", type("yes, but check twice a day")],
		["a withdrawn card", () => ({ status: "cancelled" })],
		["nobody to ask", () => ({ status: "unavailable" })],
	])("creates nobody after %s", async (_, answer) => {
		const { result } = await offer(["Wren"], answer);
		expect(result.hired).toEqual([]);
		expect(await team()).not.toContain("Wren");
	});

	it("gives a change back to the model in the operator's words", async () => {
		const { result } = await offer(["Wren"], type("check twice a day"));
		expect(result.reply).toBe("check twice a day");
	});

	it("keeps a Bot's face when its card is shown again", async () => {
		const first = await offer(["Wren"], type("check twice a day"));
		const second = await offer(["Wren"], press("skip"));
		expect(second.cards[0]?.bots[0]?.id).toBe(first.cards[0]?.bots[0]?.id);
	});

	it("gives a Bot hired again after it was removed a new id, so not the old thread", async () => {
		const first = await offer(["Wren"], press("hire"));
		const { retireBot } = await import("../agent/lib/bots");
		await retireBot(WORKSPACE, first.cards[0]!.bots[0]!.id);
		turn = "turn_1";
		const second = await offer(["Wren"], press("hire"));
		expect(second.result.hired).toEqual(["Wren"]);
		expect(second.cards[0]?.bots[0]?.id).not.toBe(first.cards[0]?.bots[0]?.id);
	});

	it("counts a Bot as hired when only the note about it could not be saved", async () => {
		const bots = await import("../agent/lib/bots");
		const hire = bots.hireBot;
		vi.spyOn(bots, "hireBot").mockImplementationOnce(async (input) => {
			await hire(input);
			throw new Error("activity not saved");
		});
		const { result } = await offer(["Wren"], press("hire"));
		expect(result.hired).toEqual(["Wren"]);
	});

	it('doesn\'t read "hire her" as a yes to a whole team', async () => {
		const { result } = await offer(["Wren", "Juno"], type("hire her"));
		expect(result.hired).toEqual([]);
	});

	it("hires only the ones still ticked", async () => {
		const { result } = await offer(["Wren", "Juno"], (card) => ({
			status: "answered",
			optionId: "hire",
			text: card.bots[1]!.id,
		}));
		expect(result.hired).toEqual(["Juno"]);
		expect(await team()).not.toContain("Wren");
	});

	it("shows no card for a name that is taken", async () => {
		await offer(["Wren"], press("hire"));
		const { result, cards } = await offer(["wren"]);
		expect(cards).toEqual([]);
		expect(result.note).toContain("already on the team");
	});

	it("keeps who joined and offers the other one again", async () => {
		const bots = await import("../agent/lib/bots");
		const hire = bots.hireBot;
		const failing = vi.spyOn(bots, "hireBot").mockImplementation(async (input) => {
			if (input.name === "Juno") throw new Error("no room");
			return hire(input);
		});
		const { result, cards, asked } = await offer(["Wren", "Juno"], press("hire"), () => {
			failing.mockRestore();
			return { status: "answered", optionId: "hire" };
		});
		expect(asked[1]?.options.map((option) => option.label)).toEqual([
			"Try Juno again",
			"Leave Juno out",
		]);
		expect(cards.some((card) => card.message.startsWith("Wren is on the team. Juno"))).toBe(true);
		expect(result.hired).toEqual(["Wren", "Juno"]);
	});
});
