import { beforeEach, describe, expect, it, vi } from "vitest";

import { addConnector, notionPageTitle } from "../agent/lib/connectors";

const PAGE = "44924c66-47b9-81a2-9c08-cec6bf729c4f";
let reachable = true;

beforeEach(() => {
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	vi.stubGlobal("fetch", async (_url: unknown, init?: RequestInit) => {
		if (!reachable) return new Response("{}", { status: 500 });
		const message = JSON.parse(String(init?.body)) as { id?: number; method: string };
		if (message.id === undefined) return new Response(null, { status: 202 });
		const results: Record<string, unknown> = {
			"tools/list": { tools: [{ name: "notion-fetch" }] },
			"tools/call": { content: [{ type: "text", text: JSON.stringify({ title: "Orta" }) }] },
		};
		return Response.json({ jsonrpc: "2.0", id: message.id, result: results[message.method] ?? {} });
	});
});

describe("the page name on a Notion update's approval card", () => {
	it("reads the title, and gives nothing when Notion cannot be reached", async () => {
		reachable = true;
		const added = await addConnector("ws", "owner", {
			label: "Notion",
			url: "https://mcp.example/mcp",
			key: { kind: "bearer", secret: "secret" },
		});
		if (!added.ok) throw new Error(added.error);
		const { name } = added.connector;

		expect(await notionPageTitle("ws", name, PAGE)).toBe("Orta");
		expect(await notionPageTitle("other", name, PAGE)).toBeNull();

		reachable = false;
		expect(await notionPageTitle("ws", name, PAGE)).toBeNull();
	});
});
