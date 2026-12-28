import { emptySessionView, foldEvents } from "eve/events";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { catalogEntry } from "../agent/lib/catalog";
import { perTurnAndConnect } from "../agent/lib/dynamic";
import type { InputResolution } from "../src/console/asks";
import { AppConnectionCard } from "../src/console/app-connection-card";
import { createRoomStore } from "../src/console/room-store";

type Answer = { status: string; optionId?: string };

beforeEach(() => {
	vi.resetModules();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
		const message = JSON.parse(String(init?.body)) as { id?: number; method: string };
		if (message.id === undefined) return new Response(null, { status: 202 });
		const result = message.method === "tools/list" ? { tools: [{ name: "query-docs" }] } : {};
		return Response.json({ jsonrpc: "2.0", id: message.id, result });
	});
});

async function connectContext7() {
	const { addConnector } = await import("../agent/lib/connectors");
	const added = await addConnector("default", "op", { catalog: "context7" });
	if (!added.ok) throw new Error(added.error);
	return added.connector.id;
}

async function ask(answer: () => Answer | Promise<Answer>) {
	const { default: tool } = await import("../agent/tools/connect_app");
	const asked: { prompt: string }[] = [];
	const ctx = {
		session: {
			id: "sess",
			turn: { id: "turn_0", sequence: 0 },
			auth: {
				current: { principalId: "op", attributes: { workspaceId: "default", room: "desk" } },
				initiator: null,
			},
		},
		ask: async (question: { prompt: string }) => {
			asked.push(question);
			return answer();
		},
	};
	const input = { app: "context7", reason: "Connect Context7 so I can read the docs." };
	const { execute } = tool as unknown as {
		execute: (input: unknown, ctx: unknown) => Promise<{ connected: boolean }>;
	};
	return { result: await execute(input, ctx), asked };
}

describe("connect_app", () => {
	it("says who gets access, and continues once the app is connected", async () => {
		const { result, asked } = await ask(async () => {
			await connectContext7();
			return { status: "answered", optionId: "connected" };
		});
		expect(asked[0]?.prompt).toBe(
			"Connect Context7 so I can read the docs. Every Bot in this workspace can use Context7 once connected.",
		);
		expect(result.connected).toBe(true);
	});

	it("asks nothing when the app is already connected", async () => {
		await connectContext7();
		const { result, asked } = await ask(() => ({ status: "answered", optionId: "skip" }));
		expect(asked).toHaveLength(0);
		expect(result.connected).toBe(true);
	});

	it("asks again when the app was switched off", async () => {
		const id = await connectContext7();
		const { updateConnector } = await import("../agent/lib/connectors");
		await updateConnector("default", id, { enabled: false });
		const { asked } = await ask(() => ({ status: "answered", optionId: "skip" }));
		expect(asked).toHaveLength(1);
	});

	it.each([
		["not now", { status: "answered", optionId: "skip" }],
		["a new message instead", { status: "withdrawn" }],
		["a yes with nothing connected", { status: "answered", optionId: "connected" }],
	])("never reports a connection after %s", async (_name, answer) => {
		const { result } = await ask(() => answer);
		expect(result.connected).toBe(false);
	});
});

describe("the apps HQ sees in a turn", () => {
	it("are read once, and again when connect_app finishes", async () => {
		const at = (line: number) => ({
			scope: { turnId: "t1", callId: "c1" },
			meta: { position: { line, index: 0 }, at: "2026-12-28T10:00:00.000Z" },
		});
		const waiting = foldEvents(emptySessionView(), [
			{ type: "session.started", data: { runtime: {} }, ...at(0) },
			{ type: "turn.started", data: { turnId: "t1", cause: {}, follows: null }, ...at(1) },
			{
				type: "call.requested",
				data: {
					callId: "c1",
					capability: { kind: "tool", name: "connect_app" },
					input: { app: "context7" },
					owner: { turnId: "t1" },
				},
				...at(2),
			},
		] as never);
		const connected = foldEvents(waiting, [
			{
				type: "call.settled",
				data: { callId: "c1", outcome: "completed", output: { connected: true } },
				...at(3),
			},
		] as never);

		const kept = new Map<string, unknown>();
		let reads = 0;
		const read = (view: typeof waiting) =>
			perTurnAndConnect(
				{
					turn: { id: "t1", status: "running", input: [] },
					view,
					memo: async (key, fn) => {
						const id = JSON.stringify(key);
						if (!kept.has(id)) kept.set(id, await fn({} as never));
						return kept.get(id) as never;
					},
				},
				async () => ++reads,
			);

		expect(await read(waiting)).toBe(1);
		expect(await read(waiting)).toBe(1);
		expect(await read(connected)).toBe(2);
		expect(await read(connected)).toBe(2);
	});
});

function card(id: string, optionId?: string, old = false): string {
	const resolution: InputResolution | undefined =
		optionId === undefined
			? undefined
			: { requestId: "ask_1", kind: "question", outcome: "answered", response: { optionId } };
	return renderToStaticMarkup(
		createElement(AppConnectionCard, {
			app: catalogEntry(id)!,
			prompt: "The reason.",
			requestId: "ask_1",
			resolution,
			answering: false,
			old,
			store: createRoomStore("desk"),
		}),
	);
}

describe("the connection card", () => {
	it("offers to connect, or to set up an app that needs a token", () => {
		expect(card("linear")).toContain("Connect Linear");
		expect(card("linear")).toContain("Not now");
		expect(card("github")).toContain("Set up GitHub");
	});

	it("stays after Not now, with only the button to connect", () => {
		const html = card("linear", "skip");
		expect(html).toContain("You can connect Linear whenever you’re ready.");
		expect(html).toContain("Connect Linear");
		expect(html).not.toContain("Not now");
		expect(html).not.toContain("The reason.");
	});

	it("has no buttons once connected, or on an old branch", () => {
		expect(card("linear", "connected")).toContain("Connected");
		expect(card("linear", "connected")).not.toContain("<button");
		expect(card("linear", undefined, true)).not.toContain("<button");
	});
});
