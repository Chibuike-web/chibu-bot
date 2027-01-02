// First: the build's Settings values over the environment, before anything below reads it (see settings/built.ts).
import "./lib/settings/built";
import { defineAgent, defineDynamic } from "eve";
import { createCompactionHarness } from "eve/experimental/harness";

import type { DynamicModelContext } from "eve";

import {
	contextToSend,
	defaultModelFor,
	gatewaySelection,
	levelOf,
	reasoningFor,
	sessionUsage,
	withOutputLimit,
} from "./lib/models";

/**
 * HQ's model on AI Gateway: the workspace's choice in the console (see
 * `lib/model-settings.ts`), else `BOT_HQ_MODEL`, else the default. Chosen once
 * per turn, never per step, so a change in the console applies from the next
 * turn and a turn never switches models halfway. Loaded lazily, so the store
 * stays out of whatever loads this definition.
 */
type HqChoice = {
	readonly selection: Awaited<ReturnType<typeof gatewaySelection>>;
	readonly picked: string | null;
};

async function hqChoice(ctx: DynamicModelContext): Promise<HqChoice> {
	const [{ resolveModel }, { operator }, { effectiveEnv }] = await Promise.all([
		import("./lib/model-settings"),
		import("./lib/session"),
		import("./lib/settings/store"),
	]);
	const workspaceId = operator(ctx).workspaceId;
	const [resolved, env] = await Promise.all([
		resolveModel(workspaceId, "hq"),
		effectiveEnv(workspaceId),
	]);
	// How hard HQ reasons, from Settings; the agent's own setting when none is chosen.
	const level = levelOf(env.BOT_HQ_REASONING);
	const off = env.BOT_HQ_REASONING?.trim() === "off";
	if (resolved.source === "default")
		return {
			selection: await gatewaySelection({
				id: defaultModelFor("hq"),
				reasoning: off ? false : null,
				level,
			}),
			picked: null,
		};
	return {
		selection: await gatewaySelection({
			id: resolved.id,
			context: contextToSend(resolved.context),
			reasoning: off ? false : resolved.reasoning,
			level,
		}),
		picked: resolved.id,
	};
}

/**
 * Chosen once a turn and kept with the session, so every step of the turn runs
 * on the same model, on any instance. A model picked in the console is handed
 * over live with its output limit (see `withOutputLimit`).
 */
const hqOnGateway = defineDynamic(async (ctx: DynamicModelContext) => {
	const choice = await ctx.memo(["model", ctx.turn?.id ?? null], () => hqChoice(ctx));
	const [{ accountGateway }, { listedModel }, { operator }] = await Promise.all([
		import("./lib/accounts/gateway"),
		import("./lib/gateway-models"),
		import("./lib/session"),
	]);
	const ownGateway = await accountGateway(operator(ctx).workspaceId);
	if (choice.picked === null && ownGateway === null) return choice.selection;
	return withOutputLimit(choice.selection, await listedModel(choice.selection.model), ownGateway);
});

/**
 * Bot HQ — the teammate you message.
 *
 * HQ routes, delegates, and reports. The actual work happens in the `teammate`
 * subagent, on a model picked per job (see `lib/models.ts`). The default handles
 * the conversation well and cheaply, and light reasoning is enough to write a
 * brief. The Models page or BOT_HQ_MODEL picks another.
 */
export default defineAgent({
	model: hqOnGateway,
	...reasoningFor(process.env.BOT_HQ_REASONING, "low"),
	compaction: {
		threshold: 0.8,
	},
	// A shared Workflow world (a Postgres one, say) lets a run outlive the process
	// that started it on a self-hosted server. Off unless named; see
	// docs/research/shared-world.md and BOT_WORKFLOW_WORLD in docs/configuration.md.
	experimental: {
		// A share of the window alone would let a model with a million tokens send 800,000 on every step.
		harness: createCompactionHarness({ thresholdTokens: 131_072 }),
		workflow: {
			// Threads and jobs read their transcripts back from their runs, so keep
			// them for the World's default period, as eve did before 0.82 (which now
			// deletes an authenticated session's run data when the session ends).
			retention: "default",
			...(process.env.BOT_WORKFLOW_WORLD?.trim()
				? { world: process.env.BOT_WORKFLOW_WORLD.trim() }
				: {}),
		},
	},
	limits: {
		// A thread is long-lived by design; cap spend, not lifetime: per window of
		// the session (a person's Continue starts the next). A job's run checks its
		// own window against the job limit.
		sessionUsage: sessionUsage(Number(process.env.BOT_HQ_COST_LIMIT_USD ?? 10)),
	},
});
