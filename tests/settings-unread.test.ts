import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * When the saved settings can't be read, the last copy read stays in force, and
 * with none yet nothing runs. Budgets, "Free models only" and Zero Data
 * Retention never turn off because the store had a bad minute.
 */

const catalog = {
	models: [
		{
			id: "free/eyes",
			name: "Eyes",
			provider: "free",
			free: true,
			inputPerM: 0,
			priceVaries: false,
			outputPerM: 0,
			context: 200_000,
			vision: true,
			structured: true,
			reasoning: true,
			zdr: "none" as const,
		},
	],
};
const owner = { workspaceId: "ws", owner: true, by: "owner" };
const UNREAD = /saved settings could not be read/;

beforeEach(() => {
	vi.resetModules();
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	for (const name of [
		"BOT_HQ_MODEL",
		"BOT_TEAMMATE_MODEL",
		"BOT_MEMORY_MODEL",
		"BOT_ZDR",
		"BOT_BUDGET_MONTHLY_USD",
	])
		vi.stubEnv(name, "");
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => new Response("unavailable", { status: 503 })),
	);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const load = async () => ({
	...(await import("../agent/lib/model-settings")),
	...(await import("../agent/lib/settings/store")),
	...(await import("../agent/lib/budget")),
});

/** Reads of the saved settings fail from here on; returns how to end that. */
async function settingsDown() {
	const { store } = await import("../agent/lib/store");
	const kv = store();
	const get = kv.get.bind(kv);
	const spy = vi.spyOn(kv, "get").mockImplementation(async (key) => {
		if (/^(settings|models)\//.test(key)) throw new Error("fetch failed");
		return get(key);
	});
	return () => spy.mockRestore();
}

/** As a server that has just started sees it: saved settings, none read yet. */
async function freshServer() {
	const { forgetModelSettings, forgetSettings } = await load();
	forgetModelSettings();
	forgetSettings();
}

const passCacheTime = () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.now() + 31_000);
};

describe("settings read before", () => {
	it("keep every role on a free model", async () => {
		const { resolveModel, saveModelSettings } = await load();
		await saveModelSettings("ws", { freeOnly: true }, "op", catalog);
		await resolveModel("ws", "hq");
		await settingsDown();
		passCacheTime();
		expect(await resolveModel("ws", "hq")).toMatchObject({ id: "free/eyes", free: true });
	});

	it("keep the budget", async () => {
		const { saveSettings, workspaceLimits } = await load();
		await saveSettings(owner, { BOT_BUDGET_MONTHLY_USD: 5 });
		await workspaceLimits("ws");
		await settingsDown();
		passCacheTime();
		expect(await workspaceLimits("ws")).toMatchObject({ monthlyUsd: 5 });
	});

	it("are read again as soon as the store answers", async () => {
		const { saveSettings, workspaceLimits } = await load();
		await saveSettings(owner, { BOT_BUDGET_MONTHLY_USD: 5 });
		await workspaceLimits("ws");
		const { updateDoc } = await import("../agent/lib/store");
		const restore = await settingsDown();
		passCacheTime();
		await workspaceLimits("ws");
		restore();
		await updateDoc<{ values: object }>("settings/_deployment.json", (doc) => ({
			...doc,
			values: { BOT_BUDGET_MONTHLY_USD: "3" },
		}));
		await updateDoc<{ values: object }>("settings/ws/settings.json", (doc) => ({
			...doc,
			values: { BOT_BUDGET_MONTHLY_USD: "3" },
		}));
		expect(await workspaceLimits("ws")).toMatchObject({ monthlyUsd: 3 });
	});
});

describe("settings never read yet", () => {
	it("stop every model choice instead of using the paid default", async () => {
		const { resolveModel, runModel, saveModelSettings } = await load();
		const { helperModel } = await import("../agent/lib/memory/capture");
		await saveModelSettings("ws", { freeOnly: true }, "op", catalog);
		await freshServer();
		await settingsDown();
		await expect(resolveModel("ws", "hq")).rejects.toThrow(UNREAD);
		await expect(runModel("ws", "standard")).rejects.toThrow(UNREAD);
		await expect(helperModel("ws")).rejects.toThrow(UNREAD);
	});

	it("stop HQ's turn", async () => {
		const { default: hq } = await import("../agent/agent");
		const { saveModelSettings } = await load();
		await saveModelSettings("ws", { freeOnly: true }, "op", catalog);
		await freshServer();
		await settingsDown();
		const model = (hq as unknown as { model: Record<symbol, (ctx: unknown) => Promise<unknown>> })
			.model[Symbol.for("eve.dynamic")]!;
		const turn = {
			session: {
				id: "s1",
				auth: {
					current: {
						principalId: "op",
						principalType: "user",
						authenticator: "test",
						attributes: { workspaceId: "ws", room: "desk" },
					},
					initiator: null,
				},
			},
			turn: { id: "turn_0" },
			memo: (_key: unknown, choose: () => unknown) => choose(),
			messages: async () => [],
		};
		await expect(model(turn)).rejects.toThrow(UNREAD);
	});

	it("admit no run, and still count what was spent", async () => {
		const { admitRun, readBudget, recordSpend, saveSettings } = await load();
		await saveSettings(owner, { BOT_BUDGET_MONTHLY_USD: 5 });
		await freshServer();
		await settingsDown();
		expect(await admitRun("ws", "run_1", 1)).toMatchObject({ ok: false, refusal: "unavailable" });
		expect(await recordSpend("ws", null, 0.5, "hq")).toMatchObject({ counted: true });
		expect((await readBudget("ws")).spentUsd).toBe(0.5);
	});

	it("send no model call without the Zero Data Retention that was saved", async () => {
		const { saveSettings } = await load();
		const { withGatewayOptions } = await import("../agent/lib/models");
		await saveSettings(owner, { BOT_ZDR: true });
		await freshServer();
		expect(await withGatewayOptions()).toEqual({ gateway: { zeroDataRetention: true } });
		await freshServer();
		await settingsDown();
		await expect(withGatewayOptions()).rejects.toThrow(UNREAD);
	});

	it("give a job back to be tried again", async () => {
		const { hireBot } = await import("../agent/lib/bots");
		const { assignJob, claimJob, getJob } = await import("../agent/lib/jobs");
		const { admitClaimedRun } = await load();
		const bot = await hireBot({
			workspaceId: "ws",
			hiredBy: "op",
			name: "Atlas",
			role: "Writer",
			persona: "Brief.",
		});
		const job = await assignJob({
			workspaceId: "ws",
			botId: bot.id,
			requestedBy: "op",
			title: "Notes",
			brief: "Write notes.",
		});
		await claimJob("ws", job.id, {
			token: "lease_A",
			forMs: 60_000,
			status: "running",
			kind: "run",
		});
		const admission = await admitClaimedRun("ws", job, "lease_A", { settingsUnread: true });
		expect(admission).toMatchObject({
			admitted: false,
			reason: expect.stringMatching(UNREAD),
			retryAt: expect.any(String),
		});
		expect(await getJob("ws", job.id)).toMatchObject({ status: "queued", lease: null });
	});
});

describe("saving while a read fails", () => {
	it("changes nothing, and the next save keeps the other choices", async () => {
		const { readModelSettings, saveModelSettings } = await load();
		await saveModelSettings("ws", { freeOnly: true, roles: { hq: "free/eyes" } }, "op", catalog);
		await freshServer();
		const restore = await settingsDown();
		await expect(
			saveModelSettings("ws", { roles: { quick: "free/eyes" } }, "op", catalog),
		).rejects.toThrow();
		restore();
		await saveModelSettings("ws", { roles: { quick: "free/eyes" } }, "op", catalog);
		expect(await readModelSettings("ws")).toMatchObject({
			freeOnly: true,
			roles: { hq: { id: "free/eyes" }, quick: { id: "free/eyes" } },
		});
	});

	it("builds on what is stored now, not on a copy read earlier", async () => {
		const { readModelSettings, saveModelSettings } = await load();
		await saveModelSettings("ws", { roles: { hq: "free/eyes" } }, "op", catalog);
		await readModelSettings("ws");
		const { updateDoc } = await import("../agent/lib/store");
		await updateDoc<object>("models/ws.json", (doc) => ({
			...doc,
			freeOnly: true,
			freeDefault: { id: "free/eyes", free: true },
		}));
		await saveModelSettings("ws", { roles: { quick: "free/eyes" } }, "op", catalog);
		expect(await readModelSettings("ws")).toMatchObject({ freeOnly: true });
	});
});
