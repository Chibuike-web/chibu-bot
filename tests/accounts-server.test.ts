import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import accounts from "../agent/channels/accounts";
import { authenticate } from "../agent/lib/access";
import { findSession, nextStep } from "../agent/lib/accounts/directory";

const SECRET = "s".repeat(32);
const ORIGIN = "https://chibu.test";

let server: ChildProcess;
let url = "";
let log = "";

function freePort(): Promise<number> {
	return new Promise((resolve) => {
		const probe = createServer().listen(0, () => {
			const address = probe.address();
			probe.close(() => resolve(typeof address === "object" && address ? address.port : 0));
		});
	});
}

beforeAll(async () => {
	const port = await freePort();
	url = `http://127.0.0.1:${port}`;
	server = spawn(
		process.execPath,
		[join("node_modules", "tsx", "dist", "cli.mjs"), "scripts/accounts-server.ts"],
		{
			env: {
				...process.env,
				NODE_ENV: "test",
				PORT: String(port),
				BOT_ACCOUNTS: "on",
				BOT_ACCOUNTS_URL: "",
				BOT_ACCOUNTS_SECRET: SECRET,
				BOT_ACCOUNT_KEY: "k".repeat(32),
				BOT_APP_URL: ORIGIN,
				BOT_DATABASE: join(mkdtempSync(join(tmpdir(), "accounts-server-")), "chibu.sqlite"),
			},
		},
	);
	server.stdout?.on("data", (chunk) => (log += chunk));
	server.stderr?.on("data", (chunk) => (log += chunk));
	await vi.waitFor(() => expect(log).toContain("Listening"), { timeout: 30_000 });
}, 40_000);

afterAll(() => {
	server.kill();
});

beforeEach(() => {
	vi.stubEnv("BOT_ACCOUNTS", "on");
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_ACCOUNTS_URL", url);
	vi.stubEnv("BOT_ACCOUNTS_SECRET", SECRET);
	// The console must work without the key, the address or the database.
	vi.stubEnv("BOT_ACCOUNT_KEY", "");
	vi.stubEnv("BOT_APP_URL", "");
	vi.stubEnv("BOT_DATABASE", "/nowhere/chibu.sqlite");
});

async function call(path: string, body?: object, cookie = ""): Promise<Response> {
	const method = body === undefined ? "GET" : "POST";
	const route = accounts.routes.find(
		(entry) => entry.method === method && entry.path === `/bot/v1/auth/${path}`,
	);
	if (!route || !("handler" in route)) throw new Error(`No route for ${path}`);

	const request = new Request(`${ORIGIN}/bot/v1/auth/${path}`, {
		method,
		headers: { cookie },
		body: JSON.stringify(body),
	});
	return (await route.handler(request, { requestIp: "203.0.113.1" } as never)) as Response;
}

describe("sign-in on its own server", () => {
	it("carries a whole sign-up, and answers the console about it", async () => {
		const signUp = await call("sign-up", {
			email: "ada@example.com",
			password: "correct horse battery",
			name: "Ada",
		});
		expect(signUp.status).toBe(200);
		expect(signUp.headers.getSetCookie()).toHaveLength(1);

		const { challengeId } = await signUp.json();
		const code = /Your code is (\d{6})/.exec(log)?.[1];
		const verified = await call("verify", { challengeId, code });
		expect(verified.status).toBe(200);
		expect(verified.headers.getSetCookie()).toHaveLength(2);

		const cookie = verified.headers.getSetCookie()[0]?.split(";")[0] ?? "";
		const session = await findSession(cookie.split("=")[1] ?? "");
		expect(session).toMatchObject({ email: "ada@example.com", name: "Ada" });
		expect(await nextStep(session?.workspaceId ?? "")).toBe("/connect/sandbox");

		const gate = await authenticate(new Request(`${ORIGIN}/bot/v1/state`, { headers: { cookie } }));
		expect(gate).toMatchObject({ ok: true, access: { workspaceId: session?.workspaceId } });

		expect((await call("sign-out", {}, cookie)).status).toBe(200);
		expect(await findSession(cookie.split("=")[1] ?? "")).toBeNull();
	});

	it("passes refusals and redirects through", async () => {
		const wrong = await call("sign-in", { email: "ben@example.com", password: "not the password" });
		expect(wrong.status).toBe(401);
		expect(await wrong.json()).toEqual({ error: "Wrong email or password." });

		const vercel = await call("vercel");
		expect(vercel.status).toBe(302);
		expect(vercel.headers.get("location")).toBe("/welcome?error=vercel-setup");
	});

	it("says so when the server is off, by a refused connection or its host's own answer", async () => {
		const body = { email: "ben@example.com", password: "not the password" };

		vi.stubEnv("BOT_ACCOUNTS_URL", `http://127.0.0.1:${await freePort()}`);
		const refused = await call("sign-in", body);
		expect(refused.status).toBe(500);
		expect(await refused.json()).toEqual({ error: "Something went wrong. Try again." });
		expect((await call("vercel")).headers.get("location")).toBe("/welcome?error=vercel");

		vi.stubEnv("BOT_ACCOUNTS_URL", url);
		vi.stubGlobal("fetch", async () => Response.json({ message: "Not found" }, { status: 404 }));
		const missing = await call("sign-in", body);
		expect(missing.status).toBe(500);
		expect(await missing.json()).toEqual({ error: "Something went wrong. Try again." });
		expect((await call("vercel")).headers.get("location")).toBe("/welcome?error=vercel");
		vi.unstubAllGlobals();
	});

	it("answers nobody without the secret", async () => {
		for (const authorization of ["", "Bearer", `Bearer ${"x".repeat(32)}`]) {
			const headers = { authorization };
			const body = JSON.stringify({ ask: "session", token: "x" });
			expect((await fetch(`${url}/ask`, { method: "POST", headers, body })).status).toBe(404);
			expect((await fetch(`${url}/bot/v1/auth/session`, { headers })).status).toBe(404);
		}
		expect((await fetch(`${url}/health`)).status).toBe(200);
	});

	it("closes the console while the accounts server is unreachable", async () => {
		vi.stubEnv("BOT_ACCOUNTS_URL", "http://127.0.0.1:1");
		const headers = { cookie: "__Host-chibu_session=anything" };
		const gate = await authenticate(new Request(`${ORIGIN}/bot/v1/state`, { headers }));
		expect(gate).toMatchObject({ ok: false, status: 503 });
	});
});
