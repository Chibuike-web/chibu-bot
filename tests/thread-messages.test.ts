import type { HookContext, HookDefinition } from "eve/hooks";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** What a thread's next session is told once the thread moves to a fresh one. */

type Handlers = Record<string, (event: unknown, ctx: HookContext) => Promise<void>>;

const session = (id: string) => ({
	id,
	auth: {
		current: {
			principalId: "operator",
			principalType: "user",
			attributes: { workspaceId: "ws", room: "desk" },
		},
		initiator: null,
	},
});

async function record(sessionId: string, type: string, data: object): Promise<void> {
	const { default: audit } = await import("../agent/hooks/audit");
	const handlers = (audit as HookDefinition).events as unknown as Handlers;
	await handlers[type]!({ type, data }, { session: session(sessionId) } as unknown as HookContext);
}

/** The person's message, as eve records it: the turn starts, then takes the message in. */
async function you(sessionId: string, deliveryId: string, text: string): Promise<void> {
	await record(sessionId, "turn.started", {});
	await record(sessionId, "delivery.consumed", { deliveryId, parts: [{ kind: "text", text }] });
}

const hq = (sessionId: string, partId: string, value: string, more: object = {}) =>
	record(sessionId, "content.completed", { partId, kind: "text", phase: "reply", value, ...more });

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
		await you("s1", "d1", "I moved to Austin.");
		await hq("s1", "p1", "Noted.");
		await you("s2", "d1", "Which city did I move to?");

		const told = await toldTo("s2");
		expect(told).toContain('{"role":"user","text":"I moved to Austin."}');
		expect(told).toContain('{"role":"assistant","text":"Noted."}');
		expect(told).not.toContain("Which city did I move to?");
	});

	it("still remembers after a second restart", async () => {
		await you("s1", "d1", "I moved to Austin.");
		await you("s2", "d1", "I like tacos.");
		await you("s3", "d1", "Lunch?");

		const told = await toldTo("s3");
		expect(told).toContain("I moved to Austin.");
		expect(told).toContain("I like tacos.");
	});

	it("is told once, on its first turn, and never in a new thread", async () => {
		await you("s1", "d1", "I moved to Austin.");
		expect(await toldTo("s1")).toBeNull();
		await you("s2", "d1", "Lunch?");
		expect(await toldTo("s2", "turn_1")).toBeNull();
	});

	it("keeps each message once, and leaves out a reply that was stopped", async () => {
		await you("s1", "d1", "Hello.");
		await hq("s1", "p1", "Hi!");
		await hq("s1", "p1", "Hi!");
		await hq("s1", "p2", "Let me exp", { interrupted: true });
		await you("s2", "d1", "Lunch?");

		const told = await toldTo("s2");
		expect(told?.split("Hi!")).toHaveLength(2);
		expect(told).not.toContain("Let me exp");
	});

	it("keeps the newest 40 messages", async () => {
		for (let n = 1; n <= 41; n += 1) await you("s1", `d${n}`, `Message ${n}.`);
		const told = await toldTo("s2");
		expect(told).not.toContain("Message 1.");
		expect(told).toContain("Message 2.");
		expect(told).toContain("Message 41.");
	});
});

describe("a thread that was started over", () => {
	it("remembers nothing, not even a reply the old session finished late", async () => {
		await you("s1", "d1", "I moved to Austin.");
		const rooms = await import("../agent/lib/roomstate");
		await rooms.resetRoom("ws", "desk");
		await hq("s1", "p1", "Austin is lovely.");
		await you("s2", "d1", "Lunch?");
		expect(await toldTo("s2")).toBeNull();
	});
});

describe("a thread taken back to an earlier message", () => {
	it("carries on from that message, without what was said after it", async () => {
		await you("s1", "d1", "I moved to Austin.");
		await you("s1", "d2", "Actually, Dallas.");
		const rooms = await import("../agent/lib/roomstate");
		const at = "2026-10-15T10:00:00.000Z";
		await rooms.noteBranch(
			"ws",
			"desk",
			{ eventId: "e0_0", eventAt: at, at, by: "Ava", jobs: [] },
			[{ role: "user", text: "I moved to Austin." }],
		);
		await rooms.restartRoom("ws", "desk");
		await you("s2", "d1", "Lunch?");

		const told = await toldTo("s2");
		expect(told).toContain("I moved to Austin.");
		expect(told).not.toContain("Dallas");
	});
});
