import { beforeEach, describe, expect, it, vi } from "vitest";

import { addConnector, allowedTools } from "../agent/lib/connectors";

const connector = {
	check: {
		ok: true,
		at: "2026-09-21T12:00:00.000Z",
		tools: ["get_me", "list_issues", "create_issue", "merge_pull_request"],
		error: null,
	},
	policy: {
		get_me: "read",
		list_issues: "read",
		create_issue: "write",
		merge_pull_request: "write",
	} as const,
};

/** Which of a connector's tools the team is offered. */
describe("allowedTools", () => {
	it("offers everything the server listed until the operator switches something off", () => {
		expect(allowedTools(connector)).toEqual(connector.check.tools);
		expect(allowedTools({ ...connector, disabledTools: ["merge_pull_request"] })).toEqual([
			"get_me",
			"list_issues",
			"create_issue",
		]);
	});
});

/** Each refusal names the box in the Connect form it is about, so the form can show it there. */
describe("addConnector's refusals", () => {
	let status = 401;

	beforeEach(() => {
		vi.stubEnv("BOT_STORE", "memory");
		vi.stubGlobal("fetch", async () => new Response("{}", { status }));
	});

	const custom = { label: "Tracker", url: "https://mcp.example/mcp" };
	const add = (input: Parameters<typeof addConnector>[2]) => addConnector("ws", "owner", input);

	it("names the box to fix", async () => {
		status = 401;
		expect(await add({ ...custom, label: " " })).toMatchObject({ field: "label" });
		expect(await add({ ...custom, url: "nope" })).toMatchObject({ field: "url" });
		expect(await add({ ...custom, connect: "nope" })).toMatchObject({ field: "connect" });
		expect(await add({ ...custom, key: { kind: "bearer" } })).toMatchObject({ field: "secret" });
		expect(
			await add({ ...custom, key: { kind: "header", header: "a b", secret: "k" } }),
		).toMatchObject({ field: "header" });
	});

	it("tells a refused key from a missing one and from a server that fails", async () => {
		const key = { kind: "bearer", secret: "k" } as const;
		status = 401;
		expect(await add({ ...custom, key })).toMatchObject({ field: "secret" });
		expect(await add({ catalog: "github", key })).toMatchObject({ field: "secret" });
		status = 403;
		expect(await add(custom)).toMatchObject({ field: "kind", error: "This server needs a key." });
		status = 500;
		expect(await add(custom)).toMatchObject({ field: "url" });
		expect(await add({ ...custom, key })).toMatchObject({ field: "url" });
		expect(await add({ catalog: "github", key })).not.toHaveProperty("field");
	});
});
