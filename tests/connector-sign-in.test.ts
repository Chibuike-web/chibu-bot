import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A connector that runs its own sign-in keeps what it had when a new sign-in is
 * cancelled, stays disconnected when a token refresh finishes late, and renews
 * its token once however many calls need it. The server is a stand-in whose
 * refresh tokens work once.
 */

const MCP = "https://mcp.example/mcp";
let tokenLifetime = 3600;
let refreshing: Promise<void> | null = null;
let issued = 0;
let renewals = 0;

beforeEach(() => {
	vi.resetModules();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	tokenLifetime = 3600;
	refreshing = null;
	issued = 0;
	renewals = 0;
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
			const asked = new URLSearchParams(String(init?.body));
			if (asked.get("grant_type") === "refresh_token") {
				renewals += 1;
				await refreshing;
				if (asked.get("refresh_token") !== `refresh_${issued}`)
					return Response.json({ error: "invalid_grant" }, { status: 400 });
			}
			issued += 1;
			return Response.json({
				access_token: `access_${issued}`,
				refresh_token: `refresh_${issued}`,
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
	// Signing in reads the server's tools, which already renews a token this short.
	renewals = 0;
	return { connectors, id, signIn };
}

describe("a connector with its own sign-in", () => {
	it("goes back to the page the sign-in started from", async () => {
		const { connectors, id } = await signedIn();
		const started = await connectors.startOAuth("ws", id, "https://bot.example", "/bot/nova");
		if (!started.ok) throw new Error(started.error);
		const state = new URL(started.url).searchParams.get("state")!;

		expect(await connectors.completeOAuth(state, "code", null)).toMatchObject({
			returnTo: "/bot/nova",
		});
	});

	it("accepts only console pages to return to", async () => {
		const { signInStartSchema } = await import("../agent/lib/schemas");
		for (const returnTo of ["/bot", "/bot/nova", "/bot/Ada%20B"])
			expect(signInStartSchema.safeParse({ returnTo }).success, returnTo).toBe(true);
		for (const returnTo of [
			"https://evil.example",
			"//evil.example",
			"/bot//evil",
			"/bot/a\r\nb",
			"/sign-in",
		])
			expect(signInStartSchema.safeParse({ returnTo }).success, returnTo).toBe(false);
	});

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

	it("renews once when two calls need a new token at the same time", async () => {
		tokenLifetime = 60;
		const { connectors, id } = await signedIn();
		tokenLifetime = 3600;
		const connector = (await connectors.getConnector("ws", id))!;
		const tokens = await Promise.all([
			connectors.connectorToken(connector),
			connectors.connectorToken(connector),
		]);
		expect(tokens.map((token) => token?.token)).toEqual([`access_${issued}`, `access_${issued}`]);
		expect(renewals).toBe(1);
	});

	it("uses the renewed token when the caller read the connector before the renewal", async () => {
		tokenLifetime = 60;
		const { connectors, id } = await signedIn();
		tokenLifetime = 3600;
		const readEarlier = (await connectors.getConnector("ws", id))!;
		await connectors.connectorToken(readEarlier);
		expect((await connectors.connectorToken(readEarlier))?.token).toBe(`access_${issued}`);
		expect(renewals).toBe(1);
	});

	it("uses the newer stored token when its own renewal is refused", async () => {
		tokenLifetime = 60;
		const { connectors, id, signIn } = await signedIn();
		tokenLifetime = 3600;
		let answer: () => void = () => undefined;
		refreshing = new Promise((resolve) => {
			answer = resolve;
		});
		const token = connectors.connectorToken((await connectors.getConnector("ws", id))!);
		await vi.waitFor(() => expect(renewals).toBe(1));
		await signIn("code", null);
		answer();
		expect((await token)?.token).toBe(`access_${issued}`);
	});
});
