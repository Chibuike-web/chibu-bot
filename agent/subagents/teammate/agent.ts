// First: the build's Settings values over the environment, before anything below reads it (see settings/built.ts).
import "../../lib/settings/built";
import type { ModelMessage } from "ai";
import { defineAgent, defineDynamic } from "eve";
import { createCompactionHarness } from "eve/experimental/harness";

import type { DynamicModelContext } from "eve";

import {
	effortInBrief,
	gatewaySelection,
	modelForEffort,
	modelInBrief,
	type ReasoningLevel,
	reasoningFor,
	sessionUsage,
	withOutputLimit,
} from "../../lib/models";

const textOf = (message: ModelMessage): string =>
	typeof message.content === "string"
		? message.content
		: Array.isArray(message.content)
			? message.content.map((part) => (part.type === "text" ? part.text : "")).join("\n")
			: "";

/**
 * The brief `run_job` sent (see `renderBrief`): the user message with the
 * job's section. Not simply the first: eve puts memory and other instructions
 * ahead of it as user messages too.
 */
export function briefText(messages: readonly ModelMessage[]): string {
	const users = messages.filter((message) => message.role === "user").map(textOf);
	return users.find((text) => /^## Job$/m.test(text)) ?? users.at(-1) ?? "";
}

type Chosen = {
	readonly id: string;
	readonly context: number | null;
	readonly reasoning: boolean | null;
	readonly level?: ReasoningLevel | null;
	/** Picked in the console (the brief names it), rather than by the job's effort. */
	readonly picked?: boolean;
};

/**
 * A job keeps the model it started with: prompt caches are per model, and a
 * brief compacted out of the history must not switch it mid-run. The brief
 * names it (`run_job` writes the workspace's choice there, see
 * `model-settings.ts`), so every step
 * agrees on any instance; a brief that names none picks by its effort.
 */
function modelFor(brief: string): Chosen {
	const named = modelInBrief(brief);
	return named === null
		? { id: modelForEffort(effortInBrief(brief)), context: null, reasoning: null }
		: { ...named, picked: true };
}

/**
 * A run that was cancelled or halted by the budget makes no further model
 * call: eve evaluates the model before every model call, and a throw here
 * fails the turn before it pays for one. Loaded lazily, so the store stays out
 * of whatever loads the agent's definition.
 */
async function refuseStoppedRun(ctx: DynamicModelContext): Promise<void> {
	const [{ stopReason }, { operator }] = await Promise.all([
		import("./lib/stops"),
		import("../../lib/session"),
	]);
	const reason = await stopReason(ctx.session.id, () => operator(ctx).workspaceId);
	if (reason !== null) throw new Error(reason);
}

/**
 * A teammate: one bot doing one job on the team's computer.
 *
 * It never sees HQ's conversation — everything it needs arrives in the brief,
 * including the job's effort, which picks the model (see `lib/models.ts`).
 * `BOT_TEAMMATE_REASONING` sets reasoning depth for every model, and the cost
 * limit is the backstop for a runaway loop.
 */
export default defineAgent({
	description:
		"Does the actual work of a job end to end: research, browser sessions, files, and drafts. Give it the full brief; it cannot see this conversation.",
	model: defineDynamic(async (ctx: DynamicModelContext) => {
		await refuseStoppedRun(ctx);
		// Chosen once for the job's session, from the brief, and kept with it.
		const model = await ctx.memo(["model", ctx.session.id], async () =>
			modelFor(briefText((await ctx.messages()) as readonly ModelMessage[])),
		);
		const selection = await gatewaySelection(model);
		const [{ accountGateway }, { listedModel }, { operator }] = await Promise.all([
			import("../../lib/accounts/gateway"),
			import("../../lib/gateway-models"),
			import("../../lib/session"),
		]);
		const ownGateway = await accountGateway(operator(ctx).workspaceId);
		if (model.picked !== true && ownGateway === null) return selection;
		// A model picked in the console is handed over live with its output limit (see `withOutputLimit`).
		return withOutputLimit(selection, await listedModel(model.id), ownGateway);
	}),
	...reasoningFor(process.env.BOT_TEAMMATE_REASONING, "medium"),
	compaction: {
		threshold: 0.75,
	},
	experimental: {
		// A share of the window alone would let a model with a million tokens send 750,000 on every step.
		harness: createCompactionHarness({ thresholdTokens: 122_880 }),
		// A job's run keeps its transcript too, as HQ's does (see agent/agent.ts).
		workflow: { retention: "default" },
	},
	limits: {
		sessionUsage: sessionUsage(Number(process.env.BOT_JOB_COST_LIMIT_USD ?? 5)),
	},
});
