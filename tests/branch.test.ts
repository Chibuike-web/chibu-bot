import { describe, expect, it } from "vitest";

import { foldUntil } from "../agent/lib/branch";
import { withBranches, type TimelineItem } from "../src/console/room-store";

/** Taking a thread back to one of its messages (D5.3). */

/** A message as eve 0.84 records it: the person's as a consumed delivery, the Bot's as a completed reply part. */
const said = (
	line: number,
	type: "delivery.consumed" | "content.completed",
	text: string,
	at: string,
) => ({
	type,
	scope: { turnId: `turn_${line}` },
	meta: { position: { line, index: 0 }, at },
	data:
		type === "delivery.consumed"
			? { deliveryId: `d${line}`, turnId: `turn_${line}`, parts: [{ kind: "text", text }] }
			: { partId: `p${line}`, runId: `r${line}`, kind: "text", phase: "reply", value: text },
});
// Two sessions of one thread; the second's lines follow the first's, so its keys start at e2.
const thread: Record<string, unknown[]> = {
	s1: [
		said(0, "delivery.consumed", "I moved to Austin.", "2026-10-15T10:00:00.000Z"),
		said(1, "content.completed", "Noted.", "2026-10-15T10:00:02.000Z"),
	],
	s2: [
		said(0, "delivery.consumed", "Lunch downtown?", "2026-10-15T10:05:00.000Z"),
		said(1, "content.completed", "Try Phoebe's.", "2026-10-15T10:05:03.000Z"),
	],
};
async function* read(sessionId: string): AsyncIterable<unknown> {
	yield* thread[sessionId] ?? [];
}

describe("foldUntil", () => {
	it("keeps the conversation up to and including the chosen message, across sessions", async () => {
		const messages = await foldUntil(["s1", "s2"], read, "2026-10-15T10:05:00.000Z", []);
		expect(messages?.map((message) => message.text)).toEqual([
			"I moved to Austin.",
			"Noted.",
			"Lunch downtown?",
		]);
	});

	it("stops early: nothing after the point is read", async () => {
		expect(await foldUntil(["s1", "s2"], read, "2026-10-15T10:00:00.000Z", [])).toEqual([
			{ role: "user", text: "I moved to Austin." },
		]);
	});

	it("finds nothing for a time when no message was said", async () => {
		expect(await foldUntil(["s1", "s2"], read, "2026-10-15T10:01:00.000Z", [])).toBeNull();
	});

	it("keeps both of two messages said at the same time", async () => {
		const at = "2026-10-15T10:00:00.000Z";
		const together = async function* () {
			yield said(0, "delivery.consumed", "Hello.", at);
			yield said(1, "delivery.consumed", "Lunch?", at);
			yield said(2, "content.completed", "Tacos.", "2026-10-15T10:00:02.000Z");
		};
		expect((await foldUntil(["s1"], together, at, []))?.map((message) => message.text)).toEqual([
			"Hello.",
			"Lunch?",
		]);
	});

	it.each([
		["said between tools", { phase: "narration" }],
		["stopped", { interrupted: true }],
	])("keeps the chosen message when it was %s", async (_, more) => {
		const reply = said(1, "content.completed", "Lisbon first.", "2026-10-15T10:00:01.000Z");
		const unfinished = async function* () {
			yield said(0, "delivery.consumed", "Plan a trip.", "2026-10-15T10:00:00.000Z");
			yield { ...reply, data: { ...reply.data, ...more } };
			yield said(2, "delivery.consumed", "No, Porto.", "2026-10-15T10:00:02.000Z");
		};
		expect(await foldUntil(["s1"], unfinished, reply.meta.at, [])).toEqual([
			{ role: "user", text: "Plan a trip." },
			{ role: "assistant", text: "Lisbon first." },
		]);
	});
});

const item = (key: string, kind: "you" | "bot", at: string, text = key): TimelineItem => ({
	kind,
	key,
	at,
	text,
});
const branch = {
	eventAt: "2026-10-15T10:00:00.000Z",
	at: "2026-10-15T10:10:00.000Z",
	by: "Ava",
	jobs: [] as { id: string; title: string; status: string }[],
};

describe("withBranches", () => {
	it("fades what came after the point and puts a divider where the new branch starts", () => {
		const items = [
			item(
				"evt_a",
				"bot",
				"2026-10-15T10:00:00.000Z",
				"Try **Phoebe's Downtown**, an American eatery on West 11th that is open until three.",
			),
			item("evt_b", "you", "2026-10-15T10:00:02.000Z"),
			item("evt_e", "you", "2026-10-15T10:11:00.000Z"),
		];
		const out = withBranches(items, [
			{
				...branch,
				jobs: [
					{ id: "job_1", title: "Book a table", status: "running" },
					{ id: "job_2", title: "Old one", status: "done" },
				],
			},
		]);
		expect(out.map((entry) => [entry.key, entry.old === true])).toEqual([
			["evt_a", false],
			["evt_b", true],
			["branch:2026-10-15T10:10:00.000Z", false],
			["evt_e", false],
		]);
		expect(out[2]).toMatchObject({
			kind: "notice",
			icon: "branch",
			label:
				"Went back to \u201cTry Phoebe's Downtown, an American eatery on West 11th\u2026\u201d",
			detail: "1 message above stay on the old branch · still going from it: Book a table",
		});
	});

	it("finds the point again after its key has moved", () => {
		const items = [
			item("e5_0", "bot", "2026-10-15T10:00:00.000Z", "Lunch?"),
			item("e11_0", "bot", "2026-10-15T10:05:00.000Z", "Dinner?"),
		];
		const moved = items.map((entry) => ({ ...entry, key: `e9${entry.key}` }));
		for (const thread of [items, moved]) {
			const divider = withBranches(thread, [branch])[2];
			expect(divider).toMatchObject({ label: "Went back to \u201cLunch?\u201d" });
		}
	});

	it("leaves a thread alone when the point is not on screen", () => {
		const items = [item("evt_x", "you", "2026-10-15T10:01:00.000Z")];
		expect(withBranches(items, [branch])).toEqual(items);
	});
});

describe("a thread's events", () => {
	it("carry a key that runs across sessions, and a cursor once their line is whole", async () => {
		const { inThread } = await import("../agent/lib/events");
		const event = { type: "content.completed", meta: { position: { line: 3, index: 1 }, at: "x" } };
		expect(inThread(event, 10)).toMatchObject({ key: "e13_1", cursor: 14 });
		// More of the same line follows: the cursor waits, so a reconnect reads the whole line again.
		expect(
			inThread({ ...event, meta: { ...event.meta, endOfLine: false } }, 10),
		).not.toHaveProperty("cursor");
	});
});
