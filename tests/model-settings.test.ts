import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CatalogModel } from "../agent/lib/gateway-models";

/**
 * Models chosen in the console: a setting wins over the deployment's defaults,
 * "Free models only" puts every role on a free model, and a choice Gateway
 * would refuse is never saved.
 */

const model = (id: string, over: Partial<CatalogModel> = {}): CatalogModel => ({
	id,
	name: id,
	provider: id.split("/")[0]!,
	free: false,
	inputPerM: 1,
	priceVaries: false,
	outputPerM: 5,
	context: 200000,
	vision: true,
	structured: true,
	reasoning: true,
	zdr: "all",
	...over,
});
const catalog = {
	models: [
		model("free/eyes", { free: true, inputPerM: 0, outputPerM: 0, zdr: "none" }),
		model("free/text", { free: true, inputPerM: 0, outputPerM: 0, vision: false, zdr: "none" }),
		model("paid/smart"),
		model("paid/noretention", { zdr: "none" }),
	],
};

/** Gateway's list as it answers now; `null` when it can't be read. */
function gatewayLists(models: readonly CatalogModel[] | null) {
	const data = (models ?? []).map((entry) => ({
		id: entry.id,
		name: entry.name,
		type: "language",
		tags: entry.vision ? ["tool-use", "vision", "structured-output"] : ["tool-use"],
		context_window: entry.context,
		zdr: entry.zdr,
		pricing: entry.free ? { input: "0", output: "0" } : { input: "0.000001", output: "0.000005" },
	}));
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => new Response(JSON.stringify({ data }), { status: models ? 200 : 503 })),
	);
}

beforeEach(() => {
	vi.resetModules();
	gatewayLists(null);
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_HQ_MODEL", "");
	vi.stubEnv("BOT_TEAMMATE_MODEL", "");
});

const load = () => import("../agent/lib/model-settings");

describe("resolving a role's model", () => {
	it("is the deployment's default until someone picks one", async () => {
		const { resolveModel } = await load();
		expect(await resolveModel("ws", "hq")).toMatchObject({
			id: "deepseek/deepseek-v4.1-flash",
			source: "default",
		});
		vi.stubEnv("BOT_HQ_MODEL", "acme/env-pick");
		expect(await resolveModel("ws", "hq")).toMatchObject({
			id: "acme/env-pick",
			source: "default",
		});
	});

	it("prefers the saved choice, per workspace, with what the list said about it", async () => {
		const { resolveModel, saveModelSettings } = await load();
		expect(
			(
				await saveModelSettings(
					"ws",
					{ roles: { hq: "paid/smart", quick: "free/text" } },
					"op",
					catalog,
				)
			).ok,
		).toBe(true);
		expect(await resolveModel("ws", "hq")).toEqual({
			id: "paid/smart",
			context: 200000,
			reasoning: true,
			free: false,
			source: "setting",
		});
		expect(await resolveModel("ws", "quick")).toMatchObject({ id: "free/text", free: true });
		expect(await resolveModel("other", "hq")).toMatchObject({ source: "default" });
	});

	it("turns a picked reasoning model's reasoning off for jobs when Settings say Off", async () => {
		const { runModel, saveModelSettings } = await load();
		expect(
			(await saveModelSettings("ws", { roles: { standard: "paid/smart" } }, "op", catalog)).ok,
		).toBe(true);
		expect(await runModel("ws", "standard")).toMatchObject({ id: "paid/smart", reasoning: true });
		vi.stubEnv("BOT_TEAMMATE_REASONING", "off");
		expect(await runModel("ws", "standard")).toMatchObject({
			id: "paid/smart",
			reasoning: false,
			level: null,
		});
	});

	it("puts every role on a free model while free-only is on, keeping roles already free", async () => {
		const { resolveModel, saveModelSettings } = await load();
		await saveModelSettings("ws", { roles: { quick: "free/text" } }, "op", catalog);
		expect((await saveModelSettings("ws", { freeOnly: true }, "op", catalog)).ok).toBe(true);
		expect(await resolveModel("ws", "quick")).toMatchObject({ id: "free/text", source: "setting" });
		expect(await resolveModel("ws", "hq")).toMatchObject({
			id: "free/eyes",
			source: "free",
			free: true,
		});
		expect(await resolveModel("ws", "deep")).toMatchObject({ id: "free/eyes" });
		await saveModelSettings("ws", { freeOnly: false }, "op", catalog);
		expect(await resolveModel("ws", "hq")).toMatchObject({ source: "default" });
	});

	it("turns free-only on over a paid choice, and gives the choice back when it is off", async () => {
		const { resolveModel, saveModelSettings } = await load();
		await saveModelSettings(
			"ws",
			{ roles: { hq: "paid/smart", deep: "newco/just-launched" } },
			"op",
			catalog,
		);
		expect((await saveModelSettings("ws", { freeOnly: true }, "op", catalog)).ok).toBe(true);
		expect(await resolveModel("ws", "hq")).toMatchObject({ id: "free/eyes", source: "free" });
		expect(await resolveModel("ws", "deep")).toMatchObject({ id: "free/eyes", source: "free" });
		expect(
			(await saveModelSettings("ws", { roles: { quick: "free/text" } }, "op", catalog)).ok,
		).toBe(true);
		await saveModelSettings("ws", { freeOnly: false }, "op", catalog);
		expect(await resolveModel("ws", "hq")).toMatchObject({ id: "paid/smart", source: "setting" });
		expect(await resolveModel("ws", "deep")).toMatchObject({ id: "newco/just-launched" });
	});

	it("moves roles off a model that stopped being free, and says so", async () => {
		const { modelsReport, resolveModel, runModel, saveModelSettings } = await load();
		await saveModelSettings(
			"ws",
			{ roles: { quick: "free/text", deep: "paid/smart" } },
			"op",
			catalog,
		);
		await saveModelSettings("ws", { freeOnly: true }, "op", catalog);
		gatewayLists([
			model("free/eyes"),
			model("free/text", { free: true, vision: false }),
			model("paid/smart"),
		]);
		expect(await resolveModel("ws", "hq")).toMatchObject({
			id: "free/text",
			source: "free",
			free: true,
		});
		expect(await runModel("ws", "deep")).toMatchObject({ id: "free/text", free: true });
		expect(await resolveModel("ws", "quick")).toMatchObject({ id: "free/text", source: "setting" });
		expect((await modelsReport("ws")).freeNotice).toBe(
			"free/eyes is no longer free. The roles that used it now use free/text.",
		);
	});

	it("moves a role whose own free model is gone from the list", async () => {
		const { modelsReport, resolveModel, saveModelSettings } = await load();
		await saveModelSettings("ws", { freeOnly: true, roles: { quick: "free/text" } }, "op", catalog);
		gatewayLists([model("free/eyes", { free: true }), model("paid/smart")]);
		expect(await resolveModel("ws", "quick")).toMatchObject({ id: "free/eyes", source: "free" });
		expect((await modelsReport("ws")).freeNotice).toContain("free/text is no longer free");
	});

	it("stays on the saved free model when the list can't be read or has none left", async () => {
		const { modelsReport, resolveModel, saveModelSettings } = await load();
		const { forgetGatewayCatalog } = await import("../agent/lib/gateway-models");
		await saveModelSettings("ws", { freeOnly: true }, "op", catalog);
		expect(await resolveModel("ws", "hq")).toMatchObject({ id: "free/eyes", free: true });
		expect((await modelsReport("ws")).freeNotice).toBeNull();

		forgetGatewayCatalog();
		gatewayLists([model("free/eyes"), model("paid/smart")]);
		expect(await resolveModel("ws", "hq")).toMatchObject({ id: "free/eyes", free: false });
		expect((await modelsReport("ws")).freeNotice).toContain("may cost money");
	});

	it("ignores legacy choices saved for another provider", async () => {
		const { writeDoc } = await import("../agent/lib/store");
		await writeDoc("models/ws.json", {
			endpoint: "http://localhost:11434/v1",
			roles: { hq: { id: "local" } },
		});
		const { resolveModel } = await load();
		expect((await resolveModel("ws", "hq")).source).toBe("default");
	});

	it("keeps saved Gateway choices when legacy variables are present", async () => {
		const { resolveModel, saveModelSettings } = await load();
		await saveModelSettings("ws", { roles: { hq: "paid/smart" } }, "op", catalog);
		vi.stubEnv("BOT_MODEL_BASE_URL", "http://localhost:11434/v1");
		expect((await resolveModel("ws", "hq")).id).toBe("paid/smart");
	});
});

describe("saving", () => {
	it("takes a model Gateway doesn't list yet, and goes back to the default on null", async () => {
		const { readModelSettings, saveModelSettings } = await load();
		const saved = await saveModelSettings(
			"ws",
			{ roles: { standard: "newco/just-launched" } },
			"op",
			catalog,
		);
		expect(saved.ok && saved.settings.roles.standard).toMatchObject({
			id: "newco/just-launched",
			listed: false,
			vision: null,
		});
		await saveModelSettings("ws", { roles: { standard: null } }, "op", catalog);
		expect((await readModelSettings("ws")).roles.standard).toBeUndefined();
	});

	it("refuses what is not a model id", async () => {
		const { saveModelSettings } = await load();
		for (const bad of ["claude", "a/b c", "../../etc/passwd", `x/${"y".repeat(130)}`]) {
			expect((await saveModelSettings("ws", { roles: { hq: bad } }, "op", catalog)).ok).toBe(false);
		}
	});

	it("refuses free-only without a free model in the list, and always lets it be turned off", async () => {
		const { readModelSettings, saveModelSettings } = await load();
		expect(await saveModelSettings("ws", { freeOnly: true }, "op", { models: [] })).toMatchObject({
			ok: false,
			error: expect.stringContaining("didn't load"),
		});
		expect(
			await saveModelSettings("ws", { freeOnly: true }, "op", { models: [model("paid/smart")] }),
		).toMatchObject({ ok: false, error: expect.stringContaining("no free models") });
		expect((await readModelSettings("ws")).freeOnly).toBe(false);

		await saveModelSettings("ws", { freeOnly: true }, "op", catalog);
		expect((await saveModelSettings("ws", { freeOnly: false }, "op", { models: [] })).ok).toBe(
			true,
		);
	});

	it("refuses a paid or unlisted model while free-only is on", async () => {
		const { saveModelSettings } = await load();
		await saveModelSettings("ws", { freeOnly: true }, "op", catalog);
		expect(
			await saveModelSettings("ws", { roles: { hq: "paid/smart" } }, "op", catalog),
		).toMatchObject({ ok: false, error: expect.stringContaining("not free") });
		expect(
			await saveModelSettings("ws", { roles: { hq: "newco/unknown" } }, "op", catalog),
		).toMatchObject({ ok: false, error: expect.stringContaining("not in AI Gateway") });
	});

	it("refuses free-only, or a model with no retention guarantee, when the deployment asks for Zero Data Retention", async () => {
		vi.stubEnv("BOT_ZDR", "1");
		const { saveModelSettings } = await load();
		expect((await saveModelSettings("ws", { freeOnly: true }, "op", catalog)).ok).toBe(false);
		expect(
			await saveModelSettings("ws", { roles: { hq: "paid/noretention" } }, "op", catalog),
		).toMatchObject({ ok: false, error: expect.stringContaining("Zero Data Retention") });
		expect((await saveModelSettings("ws", { roles: { hq: "paid/smart" } }, "op", catalog)).ok).toBe(
			true,
		);
	});

	it("drops free-only once Zero Data Retention is turned on after it, so paid models can be picked", async () => {
		const { resolveModel, saveModelSettings } = await load();
		expect((await saveModelSettings("ws", { freeOnly: true }, "op", catalog)).ok).toBe(true);
		const zdr = { ...process.env, BOT_ZDR: "1" };
		expect(
			(await saveModelSettings("ws", { roles: { hq: "paid/smart" } }, "op", catalog, zdr)).ok,
		).toBe(true);
		expect(await resolveModel("ws", "hq")).toMatchObject({ id: "paid/smart", source: "setting" });
	});

	it("is refused when the deployment locks models", async () => {
		vi.stubEnv("BOT_MODELS_EDITABLE", "off");
		const { saveModelSettings } = await load();
		expect((await saveModelSettings("ws", { roles: { hq: "paid/smart" } }, "op", catalog)).ok).toBe(
			false,
		);
	});
});
