import { createHash, randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ToolContext } from "eve/tools";

import { authenticate } from "../agent/lib/access";
import { SESSION_COOKIE, signOut } from "../agent/lib/accounts/accounts";
import { database } from "../agent/lib/accounts/database";
import { getBot } from "../agent/lib/bot-record";
import { hireBot } from "../agent/lib/bots";
import { requireTeamComputer } from "../agent/lib/computer/access";
import { roomAddress } from "../agent/lib/rooms";
import { getRoomState, noteSession } from "../agent/lib/roomstate";
import { readDoc, writeDoc } from "../agent/lib/store";
import { workspaceKey } from "../agent/lib/settings/store";

const local = "http://localhost:3000/bot/v1/state";
const remote = "https://chibu.test/bot/v1/state";

function account() {
	const db = database();
	const id = randomUUID();
	const workspaceId = "ws_" + randomUUID();
	const token = randomUUID();
	const digest = createHash("sha256").update(token).digest("base64url");
	const now = Date.now();

	db.prepare("INSERT INTO users (id,email,verified_at) VALUES (?,?,?)").run(
		id,
		id + "@example.com",
		now,
	);
	db.prepare("INSERT INTO workspaces (id,owner_id) VALUES (?,?)").run(workspaceId, id);
	db.prepare(
		"INSERT INTO sessions (token_digest,user_id,created_at,last_seen_at,expires_at) VALUES (?,?,?,?,?)",
	).run(digest, id, now, now, now + 60000);

	return { workspaceId, token, cookie: SESSION_COOKIE + "=" + token };
}

async function access(url: string, headers: Record<string, string> = {}) {
	const gate = await authenticate(new Request(url, { headers }));
	if (!gate.ok) throw new Error(gate.error);
	return gate.access;
}

describe("account workspace access", () => {
	beforeEach(() => {
		vi.stubEnv("BOT_DATABASE", ":memory:");
		vi.stubEnv("BOT_STORE", "memory");
		vi.stubEnv("BOT_ACCOUNTS", "on");
		vi.stubEnv("BOT_CONSOLE_OPEN", "1");
		vi.stubEnv("VERCEL", "");
	});

	it("keeps three accounts and the existing local workspace separate", async () => {
		const localAccess = await access(local);
		expect(localAccess.owner).toBe(true);
		const accounts = [account(), account(), account()];
		const spaces = [localAccess];

		for (const { cookie, workspaceId } of accounts) {
			const signedIn = await access(local + "?workspace=default", {
				cookie,
				"x-bot-workspace": localAccess.workspaceId,
				"x-bot-user": "operator",
			});
			expect(signedIn).toMatchObject({
				workspaceId,
				profileId: workspaceId,
				owner: false,
				profile: { source: "account" },
			});
			expect((await access(remote, { cookie })).workspaceId).toBe(workspaceId);
			spaces.push(signedIn);
		}

		const addresses = new Set<string>();
		for (const { workspaceId, user } of spaces) {
			await hireBot({
				workspaceId,
				id: "same",
				name: workspaceId,
				role: "test",
				persona: "test",
				hiredBy: user,
			});
			await noteSession(workspaceId, "desk", "chat-" + workspaceId);
			await writeDoc(workspaceKey(workspaceId), { value: workspaceId });
			addresses.add(roomAddress(workspaceId, "desk"));
		}

		expect(addresses.size).toBe(4);
		for (const { workspaceId } of spaces) {
			expect((await getBot(workspaceId, "same"))?.name).toBe(workspaceId);
			expect((await getRoomState(workspaceId, "desk"))?.sessionId).toBe("chat-" + workspaceId);
			expect((await readDoc(workspaceKey(workspaceId)))?.value).toEqual({ value: workspaceId });
		}
		expect((await access(local + "?workspace=" + accounts[0]!.workspaceId)).workspaceId).toBe(
			localAccess.workspaceId,
		);
	});

	it("rejects signed-out remote requests and stale tabs after an account change", async () => {
		const first = account();
		const second = account();
		const expected = { "x-console-workspace": first.workspaceId };
		signOut(first.token);
		for (const request of [
			new Request(remote),
			new Request(local, { headers: { "x-forwarded-host": "chibu.test" } }),
			new Request(remote, { headers: { cookie: first.cookie } }),
			new Request(local, { headers: expected }),
			new Request(local, { headers: { ...expected, cookie: second.cookie } }),
		]) {
			expect(await authenticate(request)).toMatchObject({ ok: false, status: 401 });
		}
		expect((await access(local)).owner).toBe(true);
	});
});

describe("the shared computer", () => {
	const ctx = (workspaceId: string) =>
		({
			session: { auth: { current: { attributes: { workspaceId } }, initiator: null } },
		}) as unknown as ToolContext;

	it("is closed to account workspaces", () => {
		vi.stubEnv("BOT_ACCOUNTS", "on");

		expect(() => requireTeamComputer(ctx("default"))).not.toThrow();
		expect(() => requireTeamComputer(ctx("ws_other"))).toThrow("unavailable in account workspaces");
	});
});
