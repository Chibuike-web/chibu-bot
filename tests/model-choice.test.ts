import { streamText } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CatalogModel } from "../agent/lib/gateway-models";

/**
 * The console's model choice reaches the agents: HQ picks it per turn, a job's
 * run writes it into the brief, and the teammate follows the brief, so a run
 * never switches model halfway (on any instance) and a change applies next run.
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
			context: 1_000_000,
			vision: true,
			structured: true,
			reasoning: false,
			zdr: "none",
		} satisfies CatalogModel,
	],
};

const auth = (workspaceId: string) => ({
	current: {
		principalId: "op",
		principalType: "user",
		authenticator: "test",
		attributes: { workspaceId, room: "desk" },
	},
	initiator: null,
});
type Selected = { model: { modelId: string }; modelContextWindowTokens?: number };
/** An agent's dynamic model, as eve calls it before every model call, with the live model shown by its id. eve 1.x does not export it, so it is read by the symbol `defineDynamic` keeps it under. */
const modelOf = (agent: unknown) => {
	const { model } = agent as { model: Record<symbol, (ctx: unknown) => Promise<Selected>> };
	return async (ctx: unknown) => {
		const selected = await model[Symbol.for("eve.dynamic")]!(ctx);
		return { ...selected, model: selected.model.modelId };
	};
};

/** One session as the model sees it: its memo, kept across calls, and the turn the call is in. */
function sessionOf(id: string, workspaceId: string, messages: readonly unknown[] = []) {
	const kept = new Map<string, unknown>();
	const memo = async (key: unknown, fn: (occurrence: unknown) => unknown) => {
		const name = JSON.stringify(key);
		if (!kept.has(name))
			kept.set(name, await fn({ idempotencyKey: name, abortSignal: new AbortController().signal }));
		return kept.get(name);
	};
	return (turn = "turn_0") => ({
		session: { id, auth: auth(workspaceId) },
		turn: { id: turn, status: "running", input: [] },
		memo,
		messages: async () => messages,
	});
}

beforeEach(() => {
	vi.resetModules();
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_HQ_MODEL", "");
	vi.stubEnv("BOT_TEAMMATE_MODEL", "");
	vi.stubEnv("BOT_ZDR", "");
});

describe("the brief's model line", () => {
	it("reads back what it wrote, and nothing when there is none", async () => {
		const { modelInBrief, modelLine } = await import("../agent/lib/models");
		expect(
			modelInBrief(
				`effort: quick\n${modelLine({ id: "free/eyes", context: 1_000_000, reasoning: false })}\n`,
			),
		).toEqual({ id: "free/eyes", context: 1_000_000, reasoning: false, level: null });
		expect(modelInBrief(`effort: quick\n${modelLine({ id: "acme/plain" })}`)).toEqual({
			id: "acme/plain",
			context: null,
			reasoning: null,
			level: null,
		});
		expect(modelInBrief("effort: quick")).toBeNull();
	});
});

describe("HQ", () => {
	// Gateway's listing is not reached here: a picked model goes to eve by name.
	beforeEach(() => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response("unavailable", { status: 503 })),
		);
		return () => vi.unstubAllGlobals();
	});

	it("runs on the deployment's default until the workspace picks a model, then on that from the next turn", async () => {
		const hq = modelOf((await import("../agent/agent")).default);
		const s1 = sessionOf("s1", "ws1");
		expect(await hq(s1("turn_0"))).toEqual({ model: "deepseek/deepseek-v4.1-flash" });
		const { saveModelSettings } = await import("../agent/lib/model-settings");
		await saveModelSettings("ws1", { roles: { hq: "free/eyes" } }, "op", catalog);
		// A turn keeps the model it started with; the pick applies from the next one.
		expect(await hq(s1("turn_0"))).toEqual({ model: "deepseek/deepseek-v4.1-flash" });
		// A model Gateway lists is left for eve to look up, so its output limit comes with it rather than a 4,096-token default.
		expect(await hq(s1("turn_1"))).toEqual({ model: "free/eyes", reasoning: "provider-default" });
		// One it doesn't list gets a context window, since eve could not look one up.
		await saveModelSettings("ws1", { roles: { hq: "acme/unlisted" } }, "op", catalog);
		expect(await hq(s1("turn_2"))).toMatchObject({
			model: "acme/unlisted",
			modelContextWindowTokens: 128_000,
		});
		// Another workspace keeps its own.
		expect(await hq(sessionOf("s2", "ws2")())).toEqual({ model: "deepseek/deepseek-v4.1-flash" });
	});

	it("sends no reasoning setting when Settings turn HQ's reasoning off", async () => {
		vi.stubEnv("BOT_HQ_REASONING", "off");
		const hq = modelOf((await import("../agent/agent")).default);
		expect(await hq(sessionOf("s1", "ws1")())).toEqual({
			model: "deepseek/deepseek-v4.1-flash",
			reasoning: "provider-default",
		});
	});

	it("keeps Zero Data Retention on whatever model is picked", async () => {
		vi.stubEnv("BOT_ZDR", "1");
		const hq = modelOf((await import("../agent/agent")).default);
		expect(await hq(sessionOf("s1", "ws1")())).toEqual({
			model: "deepseek/deepseek-v4.1-flash",
			modelOptions: { providerOptions: { gateway: { zeroDataRetention: true } } },
		});
	});
});

describe("a Bot's job", () => {
	it("runs on the model its brief names, and by its effort when the brief names none", async () => {
		const teammate = modelOf((await import("../agent/subagents/teammate/agent")).default);
		const turn = (
			_event: unknown,
			ctx: { session: { id: string; auth?: unknown }; messages: readonly unknown[] },
		) => teammate(sessionOf(ctx.session.id, "ws1", ctx.messages)());
		const brief = (lines: string) => [
			{ role: "user", content: `## Job\nid: job_1\n${lines}\n\nDo the thing.` },
		];
		expect(
			await turn(
				{},
				{
					session: { id: "run_a", auth: auth("ws1") },
					messages: brief("effort: quick\nmodel: free/eyes context=1000000 reasoning=no"),
				},
			),
		).toEqual({
			model: "free/eyes",
			modelContextWindowTokens: 1_000_000,
			reasoning: "provider-default",
		});
		expect(
			await turn(
				{},
				{ session: { id: "run_b", auth: auth("ws1") }, messages: brief("effort: deep") },
			),
		).toEqual({ model: "alibaba/qwen4-max" });
		// eve puts memory and other instructions ahead of the brief as user messages; the brief is still found.
		const memory = {
			role: "user",
			content: "# How to do your work: what the team remembers\n\neffort: quick",
		};
		expect(
			await turn(
				{},
				{
					session: { id: "run_c", auth: auth("ws1") },
					messages: [memory, ...brief("effort: deep\nmodel: free/eyes")],
				},
			),
		).toMatchObject({ model: "free/eyes" });
		expect(
			await turn(
				{},
				{
					session: { id: "run_d", auth: auth("ws1") },
					messages: [memory, ...brief("effort: deep")],
				},
			),
		).toEqual({ model: "alibaba/qwen4-max" });
	});
});

describe("a model picked in the console", () => {
	const listing = {
		data: [
			{
				id: "free/eyes",
				name: "Eyes",
				type: "language",
				tags: ["tool-use"],
				context_window: 1_000_000,
				max_tokens: 524_288,
				pricing: { input: "0", output: "0" },
			},
		],
	};

	it("is asked for its own output limit at each step, not the provider's 4,096-token default", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(JSON.stringify(listing))),
		);
		try {
			const teammate = modelOf((await import("../agent/subagents/teammate/agent")).default);
			const step = (
				_event: unknown,
				ctx: { session: { id: string; auth?: unknown }; messages: readonly unknown[] },
			) => teammate(sessionOf(ctx.session.id, "ws1", ctx.messages)());
			const brief = (lines: string) => [
				{ role: "user", content: `## Job\nid: job_1\n${lines}\n\nDo the thing.` },
			];
			const picked = await step(
				{},
				{
					session: { id: "run_p", auth: auth("ws1") },
					messages: brief("effort: quick\nmodel: free/eyes"),
				},
			);
			expect(picked).toMatchObject({ model: "free/eyes", modelContextWindowTokens: 1_000_000 });
			// A job on the default models runs on them as before.
			expect(
				await step(
					{},
					{ session: { id: "run_q", auth: auth("ws1") }, messages: brief("effort: deep") },
				),
			).toEqual({ model: "alibaba/qwen4-max" });
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("writes at most a ceiling's worth in one call, and sets no limit when Gateway lists none", async () => {
		vi.stubEnv("AI_GATEWAY_API_KEY", "test");
		const { liveSelection } = await import("../agent/lib/models");
		const selection = { model: "free/eyes", reasoning: "provider-default" as const };
		const asked: unknown[] = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init: { body: string }) => {
				asked.push(JSON.parse(init.body).maxOutputTokens);
				return new Response("{}", { status: 400 });
			}),
		);
		try {
			for (const listed of [
				null,
				{ context: 1000, maxOutput: null },
				{ context: 1000, maxOutput: 524_288 },
			]) {
				const { model } = liveSelection(selection, listed);
				await streamText({ model, prompt: "hi", onError: () => {} }).consumeStream();
			}
		} finally {
			vi.unstubAllGlobals();
		}
		expect(asked).toEqual([undefined, undefined, 65_536]);
		expect(liveSelection(selection, null)).not.toHaveProperty("modelContextWindowTokens");
		expect(liveSelection(selection, { context: 1000, maxOutput: 524_288 })).toMatchObject({
			reasoning: "provider-default",
			modelContextWindowTokens: 1000,
		});
	});
});

describe("a request limit", () => {
	it("reaches eve on the first refusal, with how long to wait", async () => {
		vi.stubEnv("AI_GATEWAY_API_KEY", "test");
		const refuse = vi.fn(async () =>
			Response.json(
				{ error: { type: "rate_limit_exceeded", message: "Rate limit exceeded" } },
				{ status: 429, headers: { "retry-after": "60" } },
			),
		);
		vi.stubGlobal("fetch", refuse);
		let failure: unknown;
		try {
			const { liveSelection } = await import("../agent/lib/models");
			const { model } = liveSelection({ model: "free/eyes" }, null);
			await streamText({
				model,
				prompt: "hi",
				onError: ({ error }) => {
					failure = error;
				},
			}).consumeStream();
		} finally {
			vi.unstubAllGlobals();
		}
		expect(refuse).toHaveBeenCalledTimes(1);
		expect(failure).toMatchObject({
			message: "Rate limit exceeded",
			cause: { statusCode: 429, cause: { responseHeaders: { "retry-after": "60" } } },
		});
	});
});
