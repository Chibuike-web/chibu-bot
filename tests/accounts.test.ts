import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import accounts from "../agent/channels/accounts";
import { authenticate, updateProfile } from "../agent/lib/access";
import { setupStep } from "../agent/lib/accounts/connections";
import { database } from "../agent/lib/accounts/database";
import { accountGateway, gatewayKey } from "../agent/lib/accounts/gateway";
import { helperModel } from "../agent/lib/memory/capture";
import { withOutputLimit } from "../agent/lib/models";

const ORIGIN = "https://chibu.test";
const PASSWORD = "correct horse battery";

let sent: { to: string; subject: string; text: string }[] = [];
let pending: Promise<unknown>[] = [];

beforeEach(() => {
	sent = [];
	pending = [];
	vi.stubEnv("BOT_ACCOUNTS", "on");
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_DATABASE", join(mkdtempSync(join(tmpdir(), "accounts-")), "chibu.sqlite"));
	vi.stubEnv("BOT_ACCOUNT_KEY", "k".repeat(32));
	vi.stubEnv("BOT_APP_URL", ORIGIN);
	vi.stubEnv("RESEND_API_KEY", "test");
	vi.stubEnv("BOT_EMAIL_FROM", "Chibu <hello@chibu.test>");
	vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
		sent.push(JSON.parse(String(init.body)));
		return new Response("{}");
	});
});

async function call(path: string, body?: unknown, headers: Record<string, string> = {}) {
	const method = body === undefined ? "GET" : "POST";
	const route = accounts.routes.find(
		(entry) => entry.method === method && entry.path === `/bot/v1/auth/${path}`,
	);
	if (!route || !("handler" in route)) throw new Error(`No route for ${path}`);

	const request = new Request(`${ORIGIN}/bot/v1/auth/${path}`, {
		method,
		headers,
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
	const args = {
		requestIp: "203.0.113.1",
		waitUntil: (work: Promise<unknown>) => pending.push(work),
	};
	const response = (await route.handler(request, args as never)) as Response;
	await Promise.all(pending);

	return {
		status: response.status,
		body: await response.json(),
		cookie: response.headers.get("set-cookie") ?? "",
	};
}

const code = () => /\d{6}/.exec(sent.at(-1)?.text ?? "")?.[0] ?? "";
const resetToken = () => /#token=([\w-]+)/.exec(sent.at(-1)?.text ?? "")?.[1] ?? "";
const wrong = (right: string) => (right === "000000" ? "000001" : "000000");
const count = (table: string) => database().prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n;
const expire = (table: string) => database().exec(`UPDATE ${table} SET expires_at = 0`);

async function register(email = "ada@example.com") {
	const { body } = await call("sign-up", { email, password: PASSWORD });
	await call("verify", { challengeId: body.challengeId, code: code() });
}

async function signedIn(email = "ada@example.com", password = PASSWORD) {
	const { cookie } = await call("sign-in", { email, password });
	return { cookie: cookie.split(";")[0] ?? "" };
}

describe("sign-up", () => {
	it("creates one account and one workspace after the code", async () => {
		const first = await call("sign-up", { email: " Ada@Example.com ", password: PASSWORD });
		expect(first.status).toBe(200);
		expect(sent.at(-1)?.to).toBe("ada@example.com");
		expect(count("workspaces")).toBe(0);

		const answer = { challengeId: first.body.challengeId, code: code() };
		expect((await call("verify", answer)).status).toBe(200);
		expect((await call("verify", answer)).status).toBe(400);
		expect(count("users")).toBe(1);
		expect(count("workspaces")).toBe(1);
	});

	it("signs in as soon as the code is confirmed", async () => {
		const { body } = await call("sign-up", { email: "ada@example.com", password: PASSWORD });
		const verified = await call("verify", { challengeId: body.challengeId, code: code() });

		const cookie = verified.cookie.split(";")[0] ?? "";
		expect((await call("session", undefined, { cookie })).body).toEqual({
			email: "ada@example.com",
		});
	});

	it("answers the same for an email that already has an account", async () => {
		await register();
		const again = await call("sign-up", { email: "ada@example.com", password: "another pass" });

		expect(again.status).toBe(200);
		expect(Object.keys(again.body)).toEqual(["challengeId"]);
		expect(sent.at(-1)?.subject).toBe("You already have a Chibu account");
		expect((await signedIn()).cookie).not.toBe("");
		expect((await signedIn("ada@example.com", "another pass")).cookie).toBe("");
	});

	it("never activates a password the code holder did not send", async () => {
		const mine = await call("sign-up", { email: "ada@example.com", password: PASSWORD });
		await call("sign-up", { email: "ada@example.com", password: "a stranger's pass" });

		const result = await call("verify", { challengeId: mine.body.challengeId, code: code() });
		expect(result.status).toBe(400);
		expect(count("workspaces")).toBe(0);
	});

	it("locks a code after five wrong tries, until it is sent again", async () => {
		const { body } = await call("sign-up", { email: "ada@example.com", password: PASSWORD });
		const right = code();
		for (let tries = 0; tries < 5; tries++)
			await call("verify", { challengeId: body.challengeId, code: wrong(right) });
		expect((await call("verify", { challengeId: body.challengeId, code: right })).status).toBe(400);

		await call("resend", { challengeId: body.challengeId });
		const result = await call("verify", { challengeId: body.challengeId, code: code() });
		expect(result.status).toBe(200);
	});

	it("renews the pending cookie and code together", async () => {
		const signup = await call("sign-up", { email: "ada@example.com", password: PASSWORD });
		expire("verification_codes");

		const resend = await call("resend", signup.body);
		expect(resend.cookie).toBe(signup.cookie);
		expect(resend.cookie).toContain("Max-Age=900");
		expect((await call("verify", { ...signup.body, code: code() })).status).toBe(200);
	});

	it("counts resends against the same address limit as signup and reset", async () => {
		const email = "ada@example.com";
		const signup = await call("sign-up", { email, password: PASSWORD });
		for (let i = 0; i < 3; i++) await call("reset-request", { email });

		expect((await call("resend", signup.body)).status).toBe(200);
		expect((await call("reset-request", { email })).status).toBe(429);
	});

	it("refuses a resend at the address limit without changing the code", async () => {
		const email = "ada@example.com";
		const signup = await call("sign-up", { email, password: PASSWORD });
		for (let i = 0; i < 4; i++) await call("reset-request", { email });

		expect((await call("resend", signup.body)).status).toBe(429);
		expect(sent).toHaveLength(1);
		expect((await call("verify", { ...signup.body, code: code() })).status).toBe(200);
	});

	it("resends the reminder for an existing account with the same response", async () => {
		await register();
		const signup = await call("sign-up", { email: "ada@example.com", password: PASSWORD });
		const resend = await call("resend", signup.body);

		expect(resend).toEqual({ status: 200, body: { ok: true }, cookie: signup.cookie });
		expect(sent).toHaveLength(3);
		expect(sent.at(-1)?.subject).toBe("You already have a Chibu account");
	});

	it("reports provider failures and keeps the previous code valid", async () => {
		const signup = await call("sign-up", { email: "ada@example.com", password: PASSWORD });
		using log = vi.spyOn(console, "error").mockImplementation(() => {});
		vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));

		const resend = await call("resend", signup.body);
		const failed = await call("sign-up", { email: "ben@example.com", password: PASSWORD });
		expect(resend.status).toBe(503);
		expect(resend.cookie).toBe("");
		expect(resend.body.error).toContain("couldn't send");
		expect(failed).toEqual(resend);
		expect(log).toHaveBeenCalledTimes(2);
		expect((await call("verify", { ...signup.body, code: code() })).status).toBe(200);
	});

	it("refuses an expired code", async () => {
		const { body } = await call("sign-up", { email: "ada@example.com", password: PASSWORD });
		expire("verification_codes");

		const result = await call("verify", { challengeId: body.challengeId, code: code() });
		expect(result.status).toBe(400);
	});
});

describe("names", () => {
	const saved = () => database().prepare("SELECT name FROM users").get()?.name;

	it("saves the name once the code is confirmed", async () => {
		const account = { email: "ada@example.com", password: PASSWORD, name: " Ada Lovelace " };
		const { body } = await call("sign-up", account);
		expect(saved()).toBe(null);

		await call("verify", { challengeId: body.challengeId, code: code() });
		expect(saved()).toBe("Ada Lovelace");
	});

	it("leaves the name empty when none is given", async () => {
		await register();
		expect(saved()).toBe(null);
	});
});

describe("profile", () => {
	async function access(headers: Record<string, string>) {
		const gate = await authenticate(new Request(`${ORIGIN}/bot/v1/state`, { headers }));
		if (!gate.ok) throw new Error(gate.error);
		return gate.access;
	}

	it("keeps each account's name and photo apart", async () => {
		await register("ada@example.com");
		await register("ben@example.com");
		const ada = await signedIn("ada@example.com");
		const ben = await signedIn("ben@example.com");

		await updateProfile(await access(ada), { name: "  Ada   Lovelace ", photo: "Moon" });

		expect((await access(ada)).profile).toMatchObject({
			name: "Ada Lovelace",
			email: "ada@example.com",
			source: "account",
			photo: "Moon",
		});
		expect((await access(ben)).profile).toMatchObject({ name: "ben@example.com", photo: null });

		await updateProfile(await access(ada), { name: "" });
		expect((await access(ada)).profile).toMatchObject({ name: "ada@example.com", photo: "Moon" });
	});
});

describe("sessions", () => {
	it("signs in, shows who it is, and signs out", async () => {
		await register();
		const { cookie, status } = await call("sign-in", {
			email: "ada@example.com",
			password: PASSWORD,
		});
		expect(status).toBe(200);
		expect(cookie).toContain("__Host-chibu_session=");
		expect(cookie).toContain("HttpOnly; Secure; SameSite=Lax");

		const headers = { cookie: cookie.split(";")[0] ?? "" };
		expect((await call("session", undefined, headers)).body).toEqual({ email: "ada@example.com" });
		await call("sign-out", {}, headers);
		expect((await call("session", undefined, headers)).status).toBe(401);
	});

	it("gives the same answer for a wrong password, an unknown email and an unverified one", async () => {
		await register();
		await call("sign-up", { email: "ben@example.com", password: PASSWORD });

		const tries = [
			{ email: "ada@example.com", password: "not the password" },
			{ email: "nobody@example.com", password: PASSWORD },
			{ email: "ben@example.com", password: PASSWORD },
		];
		for (const body of tries) {
			const result = await call("sign-in", body);
			expect(result).toMatchObject({ status: 401, body: { error: "Wrong email or password." } });
		}
	});

	it("ends a session that has expired or sat idle", async () => {
		await register();
		const headers = await signedIn();
		expire("sessions");
		expect((await call("session", undefined, headers)).status).toBe(401);

		const next = await signedIn();
		database().exec("UPDATE sessions SET last_seen_at = 0");
		expect((await call("session", undefined, next)).status).toBe(401);
	});

	it("replaces the old session at sign-in", async () => {
		await register();
		const old = await signedIn();
		await call("sign-in", { email: "ada@example.com", password: PASSWORD }, old);

		expect((await call("session", undefined, old)).status).toBe(401);
	});
});

describe("password reset", () => {
	it("works once, ends every session and replaces the password", async () => {
		await register();
		const headers = await signedIn();

		await call("reset-request", { email: "ada@example.com" });
		const body = { token: resetToken(), password: "a new password" };
		expect((await call("reset", body)).status).toBe(200);
		expect((await call("reset", body)).status).toBe(400);
		expect((await call("session", undefined, headers)).status).toBe(401);
		expect((await signedIn()).cookie).toBe("");
		expect((await signedIn("ada@example.com", "a new password")).cookie).not.toBe("");
	});

	it("refuses an expired link", async () => {
		await register();
		await call("reset-request", { email: "ada@example.com" });
		expire("password_resets");

		const result = await call("reset", { token: resetToken(), password: "a new password" });
		expect(result.status).toBe(400);
	});

	it("answers an unknown email the same way and sends nothing", async () => {
		const result = await call("reset-request", { email: "nobody@example.com" });

		expect(result).toMatchObject({ status: 200, body: { ok: true } });
		expect(sent).toEqual([]);
	});
});

describe("refusals", () => {
	it("is not there until accounts are turned on", async () => {
		vi.stubEnv("BOT_ACCOUNTS", "");
		const result = await call("sign-up", { email: "ada@example.com", password: PASSWORD });

		expect(result.status).toBe(404);
	});

	it("refuses another website, a huge body, bad JSON and a short password", async () => {
		const body = { email: "ada@example.com", password: PASSWORD };

		expect((await call("sign-up", body, { "sec-fetch-site": "cross-site" })).status).toBe(403);
		expect((await call("sign-up", body, { origin: "https://evil.test" })).status).toBe(403);
		expect((await call("sign-up", "x".repeat(5_000))).status).toBe(413);
		expect((await call("sign-up", "{")).status).toBe(400);
		expect((await call("sign-up", { ...body, password: "short" })).status).toBe(400);
		expect(sent).toEqual([]);
	});

	it("does not let blocked tries use up the limit everyone shares", async () => {
		for (let tries = 0; tries < 100; tries++)
			await call("reset-request", { email: "ada@example.com" });

		expect((await call("reset-request", { email: "ben@example.com" })).status).toBe(200);
	});

	it("limits how often one address can be emailed", async () => {
		const statuses: number[] = [];
		for (let tries = 0; tries < 6; tries++)
			statuses.push((await call("reset-request", { email: "ada@example.com" })).status);

		expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
	});
});

describe("connecting a sandbox", () => {
	const connection = { token: "made-up-token", teamId: "team_made", projectId: "prj_made" };
	let asked: { url: string; authorization: string | null }[] = [];

	const saved = () => database().prepare("SELECT * FROM connections").all();

	function vercelAnswers(status: number, body: object) {
		vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit) => {
			if (!String(url).startsWith("https://vercel.com/")) {
				sent.push(JSON.parse(String(init.body)));
				return new Response("{}");
			}
			asked.push({
				url: String(url),
				authorization: new Headers(init.headers).get("authorization"),
			});
			return new Response(JSON.stringify(body), {
				status,
				headers: { "content-type": "application/json" },
			});
		});
	}

	const works = () => vercelAnswers(200, { sandboxes: [], pagination: { count: 0, next: null } });

	async function signedUp() {
		const { body } = await call("sign-up", { email: "ada@chibu.test", password: PASSWORD });
		const verified = await call("verify", { challengeId: body.challengeId, code: code() });
		return { cookie: verified.cookie.split(";")[0] ?? "" };
	}

	beforeEach(() => {
		asked = [];
	});

	it("saves a checked connection with the token sealed", async () => {
		const headers = await signedUp();
		works();

		expect((await call("sandbox", connection, headers)).status).toBe(200);
		expect(asked).toHaveLength(1);
		expect(asked[0]?.authorization).toBe("Bearer made-up-token");
		expect(asked[0]?.url).toContain("teamId=team_made");
		expect(asked[0]?.url).toContain("project=prj_made");
		expect(saved()).toMatchObject([{ team_id: "team_made", project_id: "prj_made" }]);
		expect(JSON.stringify(saved())).not.toContain("made-up-token");
	});

	it("keeps the working connection when a replacement is refused", async () => {
		const headers = await signedUp();
		works();
		await call("sandbox", connection, headers);
		const before = saved();

		vercelAnswers(403, { error: { code: "forbidden", invalidToken: true } });
		const reply = await call("sandbox", { ...connection, token: "wrong" }, headers);

		expect(reply.status).toBe(400);
		expect(reply.body).toMatchObject({ field: "token" });
		expect(saved()).toEqual(before);
	});

	it("says which value Vercel could not find", async () => {
		const headers = await signedUp();
		vercelAnswers(404, { error: { code: "not_found" } });

		const reply = await call("sandbox", connection, headers);

		expect(reply.body).toMatchObject({ field: "projectId" });
		expect(saved()).toEqual([]);
	});

	it("refuses a signed-out visitor and malformed ids without asking Vercel", async () => {
		works();
		expect((await call("sandbox", connection)).status).toBe(401);

		const headers = await signedUp();
		works();
		const reply = await call("sandbox", { ...connection, teamId: "my team" }, headers);

		expect(reply.body).toMatchObject({ field: "teamId" });
		expect(asked).toEqual([]);
		expect(saved()).toEqual([]);
	});

	it("asks for the sandbox, then the gateway, then nothing", async () => {
		const headers = await signedUp();
		const workspaceId = String(database().prepare("SELECT id FROM workspaces").get()?.id);
		expect(setupStep(workspaceId)).toBe("/connect/sandbox");

		works();
		await call("sandbox", connection, headers);
		expect(setupStep(workspaceId)).toBe("/connect/gateway");

		vi.stubGlobal("fetch", async () => new Response("{}", { status: 401 }));
		const refused = await call("gateway", { key: "wrong" }, headers);
		expect(refused.body).toMatchObject({ field: "key" });
		expect(setupStep(workspaceId)).toBe("/connect/gateway");

		vi.stubGlobal("fetch", async () => new Response("{}"));
		expect((await call("gateway", { key: "vck_account" }, headers)).status).toBe(200);
		expect(setupStep(workspaceId)).toBeNull();
		expect(JSON.stringify(saved())).not.toContain("vck_account");
	});

	it("never pays for an account's models with the server's key", async () => {
		vi.stubEnv("AI_GATEWAY_API_KEY", "vck_server");
		const headers = await signedUp();
		const workspaceId = String(database().prepare("SELECT id FROM workspaces").get()?.id);

		expect(await gatewayKey("default")).toBe("vck_server");
		expect(await accountGateway("default")).toBeNull();
		await expect(accountGateway(workspaceId)).rejects.toThrow("Connect your AI gateway");
		await expect(helperModel(workspaceId)).rejects.toThrow("Connect your AI gateway");

		vi.stubGlobal("fetch", async () => new Response("{}"));
		await call("gateway", { key: "vck_account" }, headers);
		expect(await gatewayKey(workspaceId)).toBe("vck_account");
		expect(typeof (await helperModel(workspaceId)).model).toBe("object");

		const own = await accountGateway(workspaceId);
		expect(typeof withOutputLimit({ model: "a/b" }, null, own).model).toBe("object");
	});
});

describe("signing in with Vercel", () => {
	const person = { sub: "vercel-1", email: "ada@example.com", email_verified: true, name: "Ada" };

	function vercelSays(profile: object) {
		vi.stubEnv("VERCEL_APP_CLIENT_ID", "cl_test");
		vi.stubEnv("VERCEL_APP_CLIENT_SECRET", "secret_test");
		const requests: RequestInit[] = [];
		vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
			requests.push(init);
			if (url.endsWith("/token")) return Response.json({ access_token: "access_test" });
			return Response.json(profile);
		});
		return requests;
	}

	async function visit(path: string, cookie = "") {
		const url = new URL(`/bot/v1/auth/${path}`, ORIGIN);
		const route = accounts.routes.find(
			(entry) => entry.method === "GET" && entry.path === url.pathname,
		);
		if (!route || !("handler" in route)) throw new Error(`No route for ${path}`);
		const request = new Request(url, { headers: { cookie } });
		return (await route.handler(request, { requestIp: "203.0.113.1" } as never)) as Response;
	}

	async function start() {
		const response = await visit("vercel");
		const url = new URL(response.headers.get("location") ?? "");
		const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
		return { url, cookie, state: url.searchParams.get("state") };
	}

	async function finish() {
		const { cookie, state } = await start();
		return visit(`vercel/callback?code=code_test&state=${state}`, cookie);
	}

	it("opens a new account, and the same one the next time", async () => {
		const requests = vercelSays(person);
		const { url } = await start();
		expect(url.origin + url.pathname).toBe("https://vercel.com/oauth/authorize");
		expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/bot/v1/auth/vercel/callback`);

		const first = await finish();
		expect(first.headers.get("location")).toBe("/bot");
		expect(first.headers.get("set-cookie")).toContain("__Host-chibu_session=");
		expect(String(requests[0]?.body)).toContain("code_verifier=");

		vercelSays({ ...person, email: "ada@elsewhere.example" });
		await finish();
		expect(count("users")).toBe(1);
		expect(count("workspaces")).toBe(1);
	});

	it("opens the account that already has the verified email", async () => {
		await register();
		vercelSays(person);
		await finish();
		expect(count("users")).toBe(1);
		expect(count("workspaces")).toBe(1);
		expect((await call("sign-in", { email: person.email, password: PASSWORD })).status).toBe(200);
	});

	it("drops a sign-up that someone else left unfinished with that email", async () => {
		const { body } = await call("sign-up", { email: person.email, password: PASSWORD });
		const unused = code();
		vercelSays(person);
		await finish();
		const late = await call("verify", { challengeId: body.challengeId, code: unused });
		expect(late.status).toBe(400);
		expect((await call("sign-in", { email: person.email, password: PASSWORD })).status).toBe(401);
	});

	it("refuses an unverified email, a wrong state and a failed exchange", async () => {
		vercelSays({ ...person, email_verified: false });
		expect((await finish()).headers.get("location")).toBe("/welcome?error=vercel-email");

		vercelSays(person);
		const { cookie } = await start();
		const forged = await visit("vercel/callback?code=code_test&state=other", cookie);
		expect(forged.headers.get("location")).toBe("/welcome?error=vercel");

		vi.stubGlobal("fetch", async () => new Response("{}", { status: 400 }));
		expect((await finish()).headers.get("location")).toBe("/welcome?error=vercel");
		expect(count("users")).toBe(0);
	});

	it("returns quietly when the person cancels at Vercel", async () => {
		vercelSays(person);
		const { cookie, state } = await start();
		const cancelled = await visit(`vercel/callback?error=access_denied&state=${state}`, cookie);
		expect(cancelled.headers.get("location")).toBe("/welcome");
	});
});
