// First: the build's Settings values over the environment, before anything below reads it (see settings/built.ts).
import "./settings/built";
import {
	defaultSettingsMiddleware,
	gateway,
	type JSONValue,
	type LanguageModel,
	type LanguageModelMiddleware,
	wrapLanguageModel,
} from "ai";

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

export const EFFORT_DESCRIPTIONS: Readonly<Record<JobEffort, string>> = {
	quick:
		"Lookups, status checks, and simple routine monitors: one page or one query, a short answer, nothing to judge. Runs on the team's quick model.",
	standard:
		"Most work: operating a web app, reading and summarising, drafting, following a clear multi-step brief. The default.",
	deep: "Hard multi-step research or analysis, coding, ambiguous instructions, or anything high-stakes where a mistake is costly. Runs on the team's most capable model.",
};

export const isJobEffort = (value: unknown): value is JobEffort =>
	typeof value === "string" && (JOB_EFFORTS as readonly string[]).includes(value);

const DEFAULT_MODELS: Readonly<Record<JobEffort, string>> = {
	// $0.20 / $0.20 per million tokens: lookups, status checks, routine monitors.
	quick: "mistral/ministral-14b",
	// $0.30 / $1.20: most work, from browsing apps to reading and drafting.
	standard: "deepseek/deepseek-v4.1-flash",
	// $1.50 / $4.50: hard multi-step research, analysis, coding, anything high-stakes.
	deep: "alibaba/qwen4-max",
};

const MODEL_ENV: Readonly<Record<JobEffort, string>> = {
	quick: "BOT_MODEL_QUICK",
	standard: "BOT_MODEL_STANDARD",
	deep: "BOT_MODEL_DEEP",
};

export function modelForEffort(effort: JobEffort): string {
	const teammateModelOverride = process.env.BOT_TEAMMATE_MODEL?.trim();
	if (teammateModelOverride) return teammateModelOverride;
	const effortModelOverride = process.env[MODEL_ENV[effort]]?.trim();
	if (effortModelOverride) return effortModelOverride;
	return DEFAULT_MODELS[effort];
}

/** The model that reads exchanges for memories, writes intros and proposes rosters, unless `BOT_MEMORY_MODEL` names one. */
export const DEFAULT_MEMORY_MODEL = "mistral/ministral-14b";
const DEFAULT_HQ_MODEL = "deepseek/deepseek-v4.1-flash";

export const MODEL_ROLES = ["hq", "standard", "quick", "deep", "helper"] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];
export const isModelRole = (value: unknown): value is ModelRole =>
	typeof value === "string" && (MODEL_ROLES as readonly string[]).includes(value);

export function defaultModelFor(role: ModelRole): string {
	if (role === "hq") return process.env.BOT_HQ_MODEL?.trim() || DEFAULT_HQ_MODEL;
	if (role === "helper") return process.env.BOT_MEMORY_MODEL?.trim() || DEFAULT_MEMORY_MODEL;
	return modelForEffort(role);
}

export const REASONING_LEVELS = ["low", "medium", "high", "xhigh"] as const;
export type ReasoningLevel = (typeof REASONING_LEVELS)[number];

// Settings tolerate surrounding whitespace. The environment parser below requires an exact match.
export function levelOf(value: string | undefined): ReasoningLevel | null {
	const trimmed = value?.trim();
	return REASONING_LEVELS.find((level) => level === trimmed) ?? null;
}

export function reasoningLevel(
	value: string | undefined,
	fallback: ReasoningLevel,
): ReasoningLevel {
	return REASONING_LEVELS.find((level) => level === value) ?? fallback;
}

export function reasoningFor(
	value: string | undefined,
	fallback: ReasoningLevel,
): { readonly reasoning?: ReasoningLevel } {
	return { reasoning: reasoningLevel(value, fallback) };
}

export interface ModelSelection {
	readonly id: string;
	readonly context?: number | null;
	/** Whether the model reasons at all; false sends no reasoning setting. */
	readonly reasoning?: boolean | null;
	/** How hard it should reason, from Settings; the agent's own setting otherwise. */
	readonly level?: ReasoningLevel | null;
}

const MODEL_LINE = /^model: (\S+)(?: context=(\d+))?(?: reasoning=(no|low|medium|high|xhigh))?$/m;
const EFFORT_LINE = /^effort: (quick|standard|deep)$/m;

// Persist the selection in the brief so later steps keep the same model after settings change.
export function modelLine(model: ModelSelection): string {
	const context = model.context ? ` context=${model.context}` : "";
	const line = `model: ${model.id}${context}`;
	if (model.reasoning === false) return line + " reasoning=no";
	return model.level ? `${line} reasoning=${model.level}` : line;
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

export function effortInBrief(brief: string): JobEffort {
	const match = EFFORT_LINE.exec(brief)?.[1];
	return isJobEffort(match) ? match : DEFAULT_EFFORT;
}

const EVE_DEFAULT_INPUT = 40_000_000;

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
	const activeCostLimitUsd =
		Number.isFinite(costLimitUsd) && costLimitUsd > 0 ? costLimitUsd : null;
	return ({ window }) =>
		(activeCostLimitUsd !== null && (window.costUsd ?? 0) >= activeCostLimitUsd) ||
		window.inputTokens - window.cacheReadTokens >= EVE_DEFAULT_INPUT;
}

export const UNLISTED_CONTEXT_TOKENS = 128_000;

// Eve looks up listed models itself. Supplying a window overrides that lookup.
export const contextToSend = (catalogContextWindow: number | null | undefined): number | null =>
	catalogContextWindow == null ? UNLISTED_CONTEXT_TOKENS : null;

function resolveReasoning(model: ModelSelection) {
	if (model.reasoning === false) return { reasoning: "provider-default" as const };
	if (model.level) return { reasoning: model.level };
	return {};
}

export function gatewaySelection(model: ModelSelection): {
	readonly model: string;
	readonly modelOptions?: { readonly providerOptions: GatewayOptions };
	readonly modelContextWindowTokens?: number;
	readonly reasoning?: "provider-default" | ReasoningLevel;
} {
	return {
		model: model.id,
		...gatewayModelOptions(),
		...(model.context ? { modelContextWindowTokens: model.context } : {}),
		...resolveReasoning(model),
	};
}

// An explicit limit avoids provider warnings for unknown helper models.
export const HELPER_MAX_OUTPUT = 4_096;

const MAX_OUTPUT_CEILING = 65_536;

// Eve waits out a request limit, but only when it can see one. The AI SDK's own retries
// give up within seconds and hide it, so they are given an error they do not retry.
const leaveLimitToEve: LanguageModelMiddleware = {
	specificationVersion: "v4",
	wrapStream: async ({ doStream }) => {
		try {
			return await doStream();
		} catch (error) {
			if (error instanceof Error && error.name === "GatewayRateLimitError") {
				throw new Error(error.message, { cause: error });
			}
			throw error;
		}
	},
};

// Eve accepts a wrapped model only at step time, and a memo cannot hold one. Without an
// explicit output limit, Gateway can truncate a long reply or file at 4,096 tokens.
export function liveSelection<
	T extends { readonly model: string; readonly modelContextWindowTokens?: number },
>(
	selection: T,
	listed: { readonly context: number | null; readonly maxOutput?: number | null } | null,
): Omit<T, "model"> & { readonly model: LanguageModel } {
	const model = wrapLanguageModel({
		model: gateway(selection.model),
		middleware: leaveLimitToEve,
	});
	const maxOutput = listed?.maxOutput;
	if (maxOutput == null || maxOutput <= 0) return { ...selection, model };
	return {
		...selection,
		model: wrapLanguageModel({
			model,
			middleware: defaultSettingsMiddleware({
				settings: { maxOutputTokens: Math.min(maxOutput, MAX_OUTPUT_CEILING) },
			}),
		}),
		// A model newer than the build is missing from eve's own list, so it is told the context window.
		modelContextWindowTokens:
			selection.modelContextWindowTokens ?? listed?.context ?? UNLISTED_CONTEXT_TOKENS,
	};
}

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

/** `gatewayOptions` as eve wants it next to a model: `{ modelOptions: { providerOptions } }`, or nothing. */
export function gatewayModelOptions(): {
	readonly modelOptions?: { readonly providerOptions: GatewayOptions };
} {
	const options = gatewayOptions(liveEnv());
	return options === null ? {} : { modelOptions: { providerOptions: options } };
}

/** `gatewayOptions` as the AI SDK takes it on a call, merged into any provider options the call already has. */
export function withGatewayOptions<T extends Record<string, Record<string, JSONValue>>>(
	providerOptions?: T,
): (T & Partial<GatewayOptions>) | undefined {
	const options = gatewayOptions(liveEnv());
	if (options === null) return providerOptions;
	return { ...(providerOptions ?? ({} as T)), ...options };
}
