// First: the build's Settings values over the environment, before anything below reads it (see settings/built.ts).
import "./settings/built";
import { defaultSettingsMiddleware, gateway, type LanguageModel, wrapLanguageModel } from "ai";

import { liveEnv } from "./settings/store";

/**
 * Which model does a job.
 *
 * HQ rates each job's effort when it assigns it, and the teammate running the
 * job picks its model from that rating. Most work does not need the most
 * capable model, and browser work is expensive on one: every step re-sends the
 * page. A job that fails is re-run one level up (see `run_job`).
 *
 * The defaults are open-weights models the AI Gateway catalog lists as neither
 * retaining nor training on data at any provider, since Bots read inboxes and
 * documents. Override a level with `BOT_MODEL_QUICK`, `BOT_MODEL_STANDARD`, or `BOT_MODEL_DEEP`;
 * `BOT_TEAMMATE_MODEL` pins one model for every level.
 */
export const JOB_EFFORTS = ["quick", "standard", "deep"] as const;
export type JobEffort = (typeof JOB_EFFORTS)[number];

export const DEFAULT_EFFORT: JobEffort = "standard";

const DEFAULT_MODELS: Readonly<Record<JobEffort, string>> = {
	// $0.20 / $0.20 per million tokens: lookups, status checks, routine monitors.
	quick: "mistral/ministral-14b",
	// $0.30 / $1.20: most work, from browsing apps to reading and drafting.
	standard: "deepseek/deepseek-v4.1-flash",
	// $1.50 / $4.50: hard multi-step research, analysis, coding, anything high-stakes.
	deep: "alibaba/qwen4-max",
};

/**
 * What each level is for, in words HQ reads when it rates a job (see
 * `tools/assign_job.ts`).
 */
export const EFFORT_DESCRIPTIONS: Readonly<Record<JobEffort, string>> = {
	quick:
		"Lookups, status checks, and simple routine monitors: one page or one query, a short answer, nothing to judge. Runs on the team's quick model.",
	standard:
		"Most work: operating a web app, reading and summarising, drafting, following a clear multi-step brief. The default.",
	deep: "Hard multi-step research or analysis, coding, ambiguous instructions, or anything high-stakes where a mistake is costly. Runs on the team's most capable model.",
};

const MODEL_ENV: Readonly<Record<JobEffort, string>> = {
	quick: "BOT_MODEL_QUICK",
	standard: "BOT_MODEL_STANDARD",
	deep: "BOT_MODEL_DEEP",
};

export const isJobEffort = (value: unknown): value is JobEffort =>
	typeof value === "string" && (JOB_EFFORTS as readonly string[]).includes(value);

export function modelForEffort(effort: JobEffort): string {
	const pinned = process.env.BOT_TEAMMATE_MODEL?.trim();
	if (pinned) return pinned;
	const level = process.env[MODEL_ENV[effort]]?.trim();
	if (level) return level;
	return DEFAULT_MODELS[effort];
}

/** The model that reads exchanges for memories, writes intros and proposes rosters, unless `BOT_MEMORY_MODEL` names one. */
export const DEFAULT_MEMORY_MODEL = "mistral/ministral-14b";
const DEFAULT_HQ_MODEL = "deepseek/deepseek-v4.1-flash";

/**
 * The jobs a model can be chosen for, in the console (see `model-settings.ts`):
 * HQ's conversation, a Bot's job at each effort, and the helper's small calls.
 */
export const MODEL_ROLES = ["hq", "standard", "quick", "deep", "helper"] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];
export const isModelRole = (value: unknown): value is ModelRole =>
	typeof value === "string" && (MODEL_ROLES as readonly string[]).includes(value);

/** The role a job's effort runs under. */
export const effortRole = (effort: JobEffort): ModelRole => effort;

/** The deployment's own choice for a role: its environment variables, else the built-in default. */
export function defaultModelFor(role: ModelRole): string {
	if (role === "hq") return process.env.BOT_HQ_MODEL?.trim() || DEFAULT_HQ_MODEL;
	if (role === "helper") return process.env.BOT_MEMORY_MODEL?.trim() || DEFAULT_MEMORY_MODEL;
	return modelForEffort(role);
}

/** Context window assumed for a model Gateway does not list, which eve cannot look up. */
export const UNLISTED_CONTEXT_TOKENS = 128_000;

/** The context window to hand eve with a selection: only for a model Gateway does not list, which eve cannot look up. */
export const contextToSend = (listed: number | null | undefined): number | null =>
	listed == null ? UNLISTED_CONTEXT_TOKENS : null;

/** A Gateway model chosen for a turn or a job, as eve takes it: the data controls, and what eve cannot look up itself. */
export function gatewaySelection(model: {
	readonly id: string;
	readonly context?: number | null;
	/** Whether the model reasons at all; false sends no reasoning setting. */
	readonly reasoning?: boolean | null;
	/** How hard it should reason, from Settings; the agent's own setting otherwise. */
	readonly level?: ReasoningLevel | null;
}): {
	readonly model: string;
	readonly modelOptions?: { readonly providerOptions: GatewayOptions };
	readonly modelContextWindowTokens?: number;
	readonly reasoning?: "provider-default" | ReasoningLevel;
} {
	return {
		model: model.id,
		...gatewayModelOptions(),
		...(model.context ? { modelContextWindowTokens: model.context } : {}),
		// A model that does not reason gets no reasoning setting rather than one it may reject.
		...(model.reasoning === false
			? { reasoning: "provider-default" as const }
			: model.level
				? { reasoning: model.level }
				: {}),
	};
}

/**
 * What the helper may write for a hello, a team suggestion or a memory
 * change: short by design. Said outright, so a model the provider does not
 * know is not capped (and warned about) by default instead.
 */
export const HELPER_MAX_OUTPUT = 4_096;

/** The most a picked model is asked to write in one call, whatever Gateway lists. */
const MAX_OUTPUT_CEILING = 65_536;

/**
 * A step's selection for a model picked in the console, as a live model that
 * says how much it may write. eve looks a model's output limit up from Gateway
 * but does not send it with the call, and Gateway then holds a model its
 * provider does not know (MiniMax, the free default, today) to 4,096 tokens a
 * call: enough to cut a long answer, or a file written in one call, short. eve
 * takes a live model only per step, so the step resolvers hand this over; the
 * turn's choice stays an id. Without a listed limit, the selection as it was.
 */
export function withOutputLimit<
	T extends { readonly model: string; readonly modelContextWindowTokens?: number },
>(
	selection: T,
	listed: { readonly context: number | null; readonly maxOutput?: number | null } | null,
):
	| T
	| (Omit<T, "model"> & {
			readonly model: LanguageModel;
			readonly modelContextWindowTokens: number;
	  }) {
	const maxOutput = listed?.maxOutput;
	if (maxOutput == null || maxOutput <= 0) return selection;
	return {
		...selection,
		model: wrapLanguageModel({
			model: gateway(selection.model),
			middleware: defaultSettingsMiddleware({
				settings: { maxOutputTokens: Math.min(maxOutput, MAX_OUTPUT_CEILING) },
			}),
		}),
		// eve cannot look a live model up, so it is told the context window too.
		modelContextWindowTokens:
			selection.modelContextWindowTokens ?? listed?.context ?? UNLISTED_CONTEXT_TOKENS,
	};
}

/** A reasoning level from Settings, or null for anything else. */
export const levelOf = (value: string | undefined): ReasoningLevel | null =>
	(REASONING_LEVELS as readonly string[]).includes(value?.trim() ?? "")
		? (value!.trim() as ReasoningLevel)
		: null;

const MODEL_LINE = /^model: (\S+)(?: context=(\d+))?(?: reasoning=(no|low|medium|high|xhigh))?$/m;

/** The `model:` line `run_job` writes into a brief (see `renderBrief`), so every step of a run uses the model it started on. */
export function modelLine(model: {
	readonly id: string;
	readonly context?: number | null;
	readonly reasoning?: boolean | null;
	readonly level?: ReasoningLevel | null;
}): string {
	const reasoning =
		model.reasoning === false ? " reasoning=no" : model.level ? ` reasoning=${model.level}` : "";
	return `model: ${model.id}${model.context ? ` context=${model.context}` : ""}${reasoning}`;
}

export function modelInBrief(brief: string): {
	readonly id: string;
	readonly context: number | null;
	readonly reasoning: boolean | null;
	readonly level: ReasoningLevel | null;
} | null {
	const match = MODEL_LINE.exec(brief);
	if (match === null) return null;
	return {
		id: match[1]!,
		context: match[2] === undefined ? null : Number(match[2]),
		reasoning: match[3] === "no" ? false : null,
		level: levelOf(match[3]),
	};
}

/** One level up, for a job whose last run failed. */
export function nextEffort(effort: JobEffort): JobEffort {
	return effort === "quick" ? "standard" : "deep";
}

const EFFORT_LINE = /^effort: (quick|standard|deep)$/m;

/** The brief states the job's effort on its own line (see `renderBrief`). */
export function effortInBrief(brief: string): JobEffort {
	const match = EFFORT_LINE.exec(brief)?.[1];
	return isJobEffort(match) ? match : DEFAULT_EFFORT;
}

export const REASONING_LEVELS = ["low", "medium", "high", "xhigh"] as const;
export type ReasoningLevel = (typeof REASONING_LEVELS)[number];

export function reasoningLevel(
	value: string | undefined,
	fallback: ReasoningLevel,
): ReasoningLevel {
	return REASONING_LEVELS.find((level) => level === value) ?? fallback;
}

const EVE_DEFAULT_INPUT = 40_000_000;
/** One window's usage, as eve's `limits.sessionUsage` is given it. */
interface WindowUsage {
	readonly inputTokens: number;
	readonly cacheReadTokens: number;
	readonly outputTokens: number;
	readonly costUsd?: number;
}

// Each approved continuation starts a new window. Cache reads replay existing history.
export function sessionUsage(
	costLimitUsd: number,
): (usage: { readonly window: WindowUsage }) => boolean {
	const usd = Number.isFinite(costLimitUsd) && costLimitUsd > 0 ? costLimitUsd : null;
	return ({ window }) =>
		(usd !== null && (window.costUsd ?? 0) >= usd) ||
		window.inputTokens - window.cacheReadTokens >= EVE_DEFAULT_INPUT;
}

/** What AI Gateway is asked for on every call, beyond the model: JSON, as provider options must be. */
export type GatewayOptions = {
	readonly gateway: {
		readonly [key: string]: boolean | { readonly scope: string; readonly geoRegion: string };
	};
};

/**
 * AI Gateway's data controls, from the deployment's settings, for every call
 * that goes through Gateway: HQ and the teammate (eve's own calls), memory,
 * introductions and roster proposals, embeddings, and Jev.
 *
 * - `BOT_ZDR=1` asks for Zero Data Retention: only providers with a no-retention
 *   agreement serve the call (per request, on Pro and Enterprise teams).
 * - `BOT_INFERENCE_REGION=us` keeps inference in that region; Gateway fails the
 *   call rather than run it elsewhere, at a higher price.
 *
 * Either one can leave a model with no provider; Gateway then answers 400
 * `no_providers_available` and `explainGatewayError` says which setting did it.
 */
export function gatewayOptions(
	env: Readonly<Record<string, string | undefined>> = process.env,
): GatewayOptions | null {
	const gateway: Record<string, boolean | { scope: string; geoRegion: string }> = {};
	if (/^(1|true|on|yes)$/i.test(env.BOT_ZDR?.trim() ?? "")) gateway.zeroDataRetention = true;
	const region = env.BOT_INFERENCE_REGION?.trim().toLowerCase() ?? "";
	if (/^[a-z]{2,8}$/.test(region)) gateway.inferenceRegion = { scope: "zone", geoRegion: region };
	return Object.keys(gateway).length === 0 ? null : { gateway };
}

export { explainGatewayError, NO_IMAGES } from "./gateway-errors";

/** `gatewayOptions` as eve wants it next to a model: `{ modelOptions: { providerOptions } }`, or nothing. */
export function gatewayModelOptions(): {
	readonly modelOptions?: { readonly providerOptions: GatewayOptions };
} {
	// The data controls as set in Settings over the environment (see settings/store.ts).
	const options = gatewayOptions(liveEnv());
	return options === null ? {} : { modelOptions: { providerOptions: options } };
}

/** `gatewayOptions` as the AI SDK takes it on a call, merged into any provider options the call already has. */
export function withGatewayOptions<T extends Record<string, unknown>>(
	providerOptions?: T,
): (T & Partial<GatewayOptions>) | undefined {
	const options = gatewayOptions(liveEnv());
	if (options === null) return providerOptions;
	return { ...(providerOptions ?? ({} as T)), ...options };
}

export function reasoningFor(
	value: string | undefined,
	fallback: ReasoningLevel,
): { readonly reasoning?: ReasoningLevel } {
	return { reasoning: reasoningLevel(value, fallback) };
}
