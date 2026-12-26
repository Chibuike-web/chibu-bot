import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A connector that runs its own sign-in keeps what it had when a new sign-in is
 * cancelled, and stays disconnected when a token refresh finishes late. The
 * server is a stand-in.
 */

const MCP = "https://mcp.example/mcp";
let tokenLifetime = 3600;
let refreshing: Promise<void> | null = null;

beforeEach(() => {
	vi.resetModules();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	tokenLifetime = 3600;
	refreshing = null;
	vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
		const url = String(input);
		if (url === MCP) {
			if (!new Headers(init?.headers).has("authorization"))
				return new Response("{}", { status: 401 });
			const message = JSON.parse(String(init?.body)) as { id?: number; method: string };
			if (message.id === undefined) return new Response(null, { status: 202 });
			const result = message.method === "tools/list" ? { tools: [{ name: "get_page" }] } : {};
			return Response.json({ jsonrpc: "2.0", id: message.id, result });
		}
		if (url.endsWith("/.well-known/oauth-authorization-server"))
			return Response.json({
				authorization_endpoint: "https://mcp.example/authorize",
				token_endpoint: "https://mcp.example/token",
				registration_endpoint: "https://mcp.example/register",
			});
		if (url.endsWith("/register")) return Response.json({ client_id: "client" }, { status: 201 });
		if (url.endsWith("/token")) {
			if (String(init?.body).includes("grant_type=refresh_token")) await refreshing;
			return Response.json({
				access_token: "access",
				refresh_token: "refresh",
				expires_in: tokenLifetime,
			});
		}
		return new Response("{}", { status: 404 });
	});
});

async function signedIn() {
	const connectors = await import("../agent/lib/connectors");
	const added = await connectors.addConnector("ws", "owner", { label: "Example", url: MCP });
	if (!added.ok) throw new Error(added.error);
	const { id } = added.connector;
	const signIn = async (code: string | null, error: string | null) => {
		const started = await connectors.startOAuth("ws", id, "https://bot.example");
		if (!started.ok) throw new Error(started.error);
		const state = new URL(started.url).searchParams.get("state")!;
		return connectors.completeOAuth(state, code, error);
	};
	expect(await signIn("code", null)).toMatchObject({ error: null });
	return { connectors, id, signIn };
}

describe("a connector with its own sign-in", () => {
	it("keeps its tools when signing in again is cancelled", async () => {
		const { connectors, id, signIn } = await signedIn();
		await signIn(null, "access_denied");
		const connector = (await connectors.getConnector("ws", id))!;
		expect(connector.check.ok).toBe(false);
		expect(connectors.allowedTools(connector)).toEqual(["get_page"]);
	});

	it("stays disconnected when a refresh that was under way finishes", async () => {
		tokenLifetime = 1;
		const { connectors, id } = await signedIn();
		let finish: () => void = () => undefined;
		refreshing = new Promise((resolve) => {
			finish = resolve;
		});
		const token = connectors.connectorToken((await connectors.getConnector("ws", id))!);
		await connectors.disconnectOAuth("ws", id);
		finish();
		expect(await token).toBeNull();
		expect((await connectors.getConnector("ws", id))!.auth).toMatchObject({ sealed: null });
	});
});
