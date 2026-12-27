import { isModelId } from "./model-id";
import { type Catalog, type CatalogModel, freeDefault, gatewayCatalog } from "./gateway-models";
import {
	contextToSend,
	defaultModelFor,
	isModelRole,
	type JobEffort,
	levelOf,
	MODEL_ROLES,
	type ModelRole,
} from "./models";
import { effectiveEnv, SETTINGS_UNREAD } from "./settings/store";

/**
 * Which AI Gateway model each role runs on, chosen in the console's Models page.
 *
 * A setting saved here wins over the deployment's environment variables, which
 * stay the defaults (see `defaultModelFor`). Each chosen model is stored with
 * what Gateway's list said about it when it was saved. "Free models only" puts
 * every role on a free model: a role set to a free model keeps it; any other
 * gets the free default, also picked at save time, and its own choice back once
 * the switch is off. A model that stops being free is replaced as roles resolve
 * (see `withFreeNow`).
 */
export interface ChosenModel {
	readonly id: string;
	/** In Gateway's list when it was saved; an unlisted id is allowed (the list can lag). */
	readonly listed: boolean;
	readonly free: boolean;
	readonly context: number | null;
	/** Null where it is not known (an unlisted id). */
	readonly vision: boolean | null;
	readonly structured: boolean | null;
	readonly reasoning: boolean | null;
	readonly zdr: "all" | "some" | "none" | null;
}

export interface ModelSettings {
	readonly freeOnly: boolean;
	readonly roles: Readonly<Partial<Record<ModelRole, ChosenModel>>>;
	/** The free model every other role runs on while `freeOnly` is on. */
	readonly freeDefault: ChosenModel | null;
	readonly at: string | null;
	readonly by: string | null;
	/** Ignore legacy choices saved for a different provider. */
	readonly endpoint?: string | null;
}

function forHere(
	settings: ModelSettings,
	env: Readonly<Record<string, string | undefined>>,
): ModelSettings {
	if (settings.endpoint != null) return EMPTY;
	if (zdrAsked(env)) return { ...settings, freeOnly: false };
	return settings;
}

export interface ResolvedModel {
	readonly id: string;
	/** Known context window, for a model eve cannot look up in Gateway's catalog. */
	readonly context: number | null;
	/** Whether the model reasons; null when not known. */
	readonly reasoning: boolean | null;
	readonly free: boolean;
	readonly source: "setting" | "free" | "default";
}

const EMPTY: ModelSettings = { freeOnly: false, roles: {}, freeDefault: null, at: null, by: null };
const CACHE_MS = 30_000;
const key = (workspaceId: string) => `models/${workspaceId}.json`;

const cache = new Map<string, { readonly settings: ModelSettings; readonly until: number }>();

const fromStored = (stored: ModelSettings | null): ModelSettings =>
	stored === null ? EMPTY : { ...EMPTY, ...stored, roles: stored.roles ?? {} };

/**
 * The workspace's model settings, cached for 30 seconds (another instance may
 * serve the old ones that long). When a read fails, the last copy stays in
 * force; with none yet it throws, since "Free models only" may be on.
 */
export async function readModelSettings(workspaceId: string): Promise<ModelSettings> {
	const hit = cache.get(workspaceId);
	if (hit !== undefined && hit.until > Date.now()) return hit.settings;
	// Loaded lazily, as `machine.ts` does: this module is reached from workflow code, which may not bundle the store.
	const { readDoc } = await import("./store");
	let settings: ModelSettings;
	try {
		settings = fromStored((await readDoc<ModelSettings>(key(workspaceId)))?.value ?? null);
	} catch (error) {
		if (hit !== undefined) return hit.settings;
		throw new Error(SETTINGS_UNREAD, { cause: error });
	}
	cache.set(workspaceId, { settings, until: Date.now() + CACHE_MS });
	return settings;
}

/** Whether people may change models from the console (`BOT_MODELS_EDITABLE=off` locks it). */
export const modelsEditable = (
	env: Readonly<Record<string, string | undefined>> = process.env,
): boolean => !/^(0|false|off|no)$/i.test(env.BOT_MODELS_EDITABLE?.trim() ?? "");

const zdrAsked = (env: Readonly<Record<string, string | undefined>>) =>
	/^(1|true|on|yes)$/i.test(env.BOT_ZDR?.trim() ?? "");

function chosen(id: string, entry: CatalogModel | undefined): ChosenModel {
	if (entry === undefined)
		return {
			id,
			listed: false,
			free: false,
			context: null,
			vision: null,
			structured: null,
			reasoning: null,
			zdr: null,
		};
	return {
		id,
		listed: true,
		free: entry.free,
		context: entry.context,
		vision: entry.vision,
		structured: entry.structured,
		reasoning: entry.reasoning,
		zdr: entry.zdr,
	};
}

export interface ModelSettingsInput {
	readonly freeOnly?: boolean;
	/** A model id for a role, or null to go back to the deployment's default. */
	readonly roles?: Readonly<Partial<Record<ModelRole, string | null>>>;
}

type Saved = { ok: true; settings: ModelSettings } | { ok: false; error: string };

/**
 * Saves the workspace's model settings, checked against Gateway's list. Refuses
 * a paid or unlisted model while "Free models only" is on, that switch when the
 * list has no free model to use (or could not be read), and a model without
 * Zero Data Retention while the deployment asks for it (`BOT_ZDR`), since
 * Gateway would refuse every call to it.
 */
export async function saveModelSettings(
	workspaceId: string,
	input: ModelSettingsInput,
	by: string,
	catalog: Pick<Catalog, "models">,
	env?: Readonly<Record<string, string | undefined>>,
): Promise<Saved> {
	const settingsEnv = env ?? (await effectiveEnv());
	if (!modelsEditable(settingsEnv))
		return { ok: false, error: "Models are set by this deployment and cannot be changed here." };
	const { updateDoc } = await import("./store");
	let saved: Saved = { ok: false, error: "Could not save." };
	await updateDoc<ModelSettings>(key(workspaceId), (stored) => {
		saved = withChanges(forHere(fromStored(stored), settingsEnv), input, by, catalog, settingsEnv);
		return saved.ok ? saved.settings : null;
	});
	cache.delete(workspaceId);
	return saved;
}

function withChanges(
	current: ModelSettings,
	input: ModelSettingsInput,
	by: string,
	catalog: Pick<Catalog, "models">,
	env: Readonly<Record<string, string | undefined>>,
): Saved {
	const freeOnly = input.freeOnly ?? current.freeOnly;
	if (freeOnly && zdrAsked(env))
		return {
			ok: false,
			error: "This deployment asks for Zero Data Retention (BOT_ZDR), and no free model offers it.",
		};
	const byId = new Map(catalog.models.map((model) => [model.id, model]));
	const roles: Partial<Record<ModelRole, ChosenModel>> = { ...current.roles };
	for (const role of MODEL_ROLES) {
		if (input.roles === undefined || !(role in input.roles)) continue;
		const value = input.roles[role];
		if (value === null || value === undefined || value.trim() === "") {
			delete roles[role];
			continue;
		}
		const id = value.trim();
		if (!isModelId(id)) {
			return {
				ok: false,
				error: `"${id.slice(0, 60)}" is not a model id. They look like provider/model, such as deepseek/deepseek-v4.1-flash.`,
			};
		}
		const model = chosen(id, byId.get(id));
		if (freeOnly && !model.free) {
			return {
				ok: false,
				error: model.listed
					? `${model.id} is not free on AI Gateway. Turn off "Free models only" to use it.`
					: `${model.id} is not in AI Gateway's list, so it can't be checked as free.`,
			};
		}
		roles[role] = model;
	}
	for (const [role, model] of Object.entries(roles) as [ModelRole, ChosenModel][]) {
		if (zdrAsked(env) && model.zdr === "none")
			return {
				ok: false,
				error: `${model.id} offers no Zero Data Retention, which this deployment asks for (BOT_ZDR). Gateway would refuse every call to it (${role}).`,
			};
	}
	const freePick = freeOnly ? freeDefault(catalog) : undefined;
	if (freeOnly && freePick === undefined) {
		return {
			ok: false,
			error:
				catalog.models.length === 0
					? "Free models only needs AI Gateway's model list, which didn't load. Nothing was changed. Try again in a minute."
					: "AI Gateway has no free models right now, so Free models only can't be used. Nothing was changed.",
		};
	}
	return {
		ok: true,
		settings: {
			freeOnly,
			roles,
			freeDefault: freePick === undefined ? null : chosen(freePick.id, freePick),
			at: new Date().toISOString(),
			by,
		},
	};
}

/**
 * The settings with "Free models only" as Gateway's list has it now: a model
 * that is no longer free gives way to one that is. The saved free default stays
 * when the list can't be read or has no free model left.
 */
function withFreeNow(settings: ModelSettings, catalog: Pick<Catalog, "models">): ModelSettings {
	if (!settings.freeOnly || settings.freeDefault === null || catalog.models.length === 0)
		return settings;
	const freeIds = new Set(catalog.models.filter((model) => model.free).map((model) => model.id));
	const roles: Partial<Record<ModelRole, ChosenModel>> = {};
	for (const role of MODEL_ROLES) {
		const model = settings.roles[role];
		if (model !== undefined) roles[role] = { ...model, free: freeIds.has(model.id) };
	}
	if (freeIds.has(settings.freeDefault.id)) return { ...settings, roles };
	const replacement = freeDefault(catalog);
	return {
		...settings,
		roles,
		freeDefault:
			replacement === undefined
				? { ...settings.freeDefault, free: false }
				: chosen(replacement.id, replacement),
	};
}

/** What the page says when `withFreeNow` replaced a model, or found no free one to use. */
function freeNotice(
	saved: ModelSettings,
	now: ModelSettings,
	catalog: Pick<Catalog, "models">,
): string | null {
	if (!saved.freeOnly || now.freeDefault === null || catalog.models.length === 0) return null;
	const byId = new Map(catalog.models.map((model) => [model.id, model]));
	const nameOf = (id: string) => byId.get(id)?.name ?? id;
	const current = nameOf(now.freeDefault.id);
	if (!now.freeDefault.free)
		return `AI Gateway has no free models right now. Every role uses ${current}, which may cost money.`;
	const replaced = new Set<string>();
	for (const role of MODEL_ROLES) {
		const { id } = resolveFrom(saved, role);
		if (!byId.get(id)?.free) replaced.add(nameOf(id));
	}
	if (replaced.size === 0) return null;
	const names = new Intl.ListFormat("en").format(replaced);
	return replaced.size === 1
		? `${names} is no longer free. The roles that used it now use ${current}.`
		: `${names} are no longer free. The roles that used them now use ${current}.`;
}

/** The model a role runs on for this workspace: its setting, else the free default under "free only", else the deployment's default. */
export async function resolveModel(workspaceId: string, role: ModelRole): Promise<ResolvedModel> {
	const fallback: ResolvedModel = {
		id: defaultModelFor(role),
		context: null,
		reasoning: null,
		free: false,
		source: "default",
	};
	// Only choices made for this provider apply; "free only" is AI Gateway's.
	const settings = forHere(await readModelSettings(workspaceId), await effectiveEnv());
	if (!settings.freeOnly) return resolveFrom(settings, role, fallback);
	return resolveFrom(withFreeNow(settings, await gatewayCatalog()), role, fallback);
}

/** `resolveModel` given the settings; for the page, which shows what each role resolves to. */
export function resolveFrom(
	settings: ModelSettings,
	role: ModelRole,
	fallback: ResolvedModel = {
		id: defaultModelFor(role),
		context: null,
		reasoning: null,
		free: false,
		source: "default",
	},
): ResolvedModel {
	const set = settings.roles[role];
	const as = (model: ChosenModel, source: ResolvedModel["source"]): ResolvedModel => ({
		id: model.id,
		context: model.context,
		reasoning: model.reasoning,
		free: model.free,
		source,
	});
	if (settings.freeOnly && settings.freeDefault !== null) {
		if (set !== undefined && set.free) return as(set, "setting");
		return as(settings.freeDefault, "free");
	}
	return set === undefined ? fallback : as(set, "setting");
}

const BOT_ROLES: readonly ModelRole[] = ["standard", "quick", "deep"];

/** What will go wrong with a role's model, in plain words, from what Gateway's list says about it now. */
export function roleWarnings(
	role: ModelRole,
	settings: ModelSettings,
	resolved: ResolvedModel,
	catalog: Pick<Catalog, "models" | "error">,
	env: Readonly<Record<string, string | undefined>> = process.env,
): string[] {
	const entry = catalog.models.find((model) => model.id === resolved.id);
	const set = settings.roles[role];
	const warnings: string[] = [];
	if (entry === undefined && catalog.error === null && catalog.models.length > 0) {
		warnings.push(
			set !== undefined && set.listed
				? "AI Gateway no longer lists this model; calls to it may fail."
				: "This model is not in AI Gateway's list; check the name.",
		);
	}
	if (entry !== undefined && BOT_ROLES.includes(role) && !entry.vision)
		warnings.push("Can't see screenshots, so browser steps will fail.");
	if (entry !== undefined && role === "helper" && !entry.structured)
		warnings.push("This model can't answer in a fixed format, so memories may not be saved.");
	if (entry !== undefined && zdrAsked(env) && entry.zdr === "none")
		warnings.push("No Zero Data Retention, so Gateway will refuse it.");
	return warnings;
}

export interface ModelsReport {
	readonly editable: boolean;
	readonly zdr: boolean;
	readonly freeOnly: boolean;
	readonly freeDefault: ChosenModel | null;
	readonly freeNotice: string | null;
	readonly at: string | null;
	readonly by: string | null;
	readonly catalog: Catalog;
	readonly roles: readonly {
		readonly role: ModelRole;
		readonly setting: ChosenModel | null;
		readonly default: string;
		readonly resolved: ResolvedModel;
		readonly warnings: readonly string[];
	}[];
}

/** Everything the Models page shows for a workspace. */
export async function modelsReport(workspaceId: string): Promise<ModelsReport> {
	const env = await effectiveEnv();
	const saved = forHere(await readModelSettings(workspaceId), env);
	const catalog = await gatewayCatalog();
	const settings = withFreeNow(saved, catalog);
	return {
		editable: modelsEditable(env),
		zdr: zdrAsked(env),
		freeOnly: settings.freeOnly,
		freeDefault: settings.freeDefault,
		freeNotice: freeNotice(saved, settings, catalog),
		at: settings.at,
		by: settings.by,
		catalog,
		roles: MODEL_ROLES.map((role) => {
			const resolved = resolveFrom(settings, role);
			return {
				role,
				setting: settings.roles[role] ?? null,
				default: defaultModelFor(role),
				resolved,
				warnings: roleWarnings(role, settings, resolved, catalog, env),
			};
		}),
	};
}

/** A request body as `saveModelSettings` takes it; null when it is not one. */
export function settingsInput(body: unknown): ModelSettingsInput | null {
	if (typeof body !== "object" || body === null) return null;
	const record = body as Record<string, unknown>;
	const input: { freeOnly?: boolean; roles?: Partial<Record<ModelRole, string | null>> } = {};
	if (record.freeOnly !== undefined) {
		if (typeof record.freeOnly !== "boolean") return null;
		input.freeOnly = record.freeOnly;
	}
	if (record.roles !== undefined) {
		if (typeof record.roles !== "object" || record.roles === null || Array.isArray(record.roles))
			return null;
		const roles: Partial<Record<ModelRole, string | null>> = {};
		for (const [role, value] of Object.entries(record.roles as Record<string, unknown>)) {
			if (!isModelRole(role) || (value !== null && typeof value !== "string")) return null;
			roles[role] = value;
		}
		input.roles = roles;
	}
	return input;
}

export async function runModel(
	workspaceId: string,
	effort: JobEffort,
): Promise<{
	id: string;
	context: number | null;
	reasoning: boolean | null;
	level: ReturnType<typeof levelOf>;
	free: boolean;
}> {
	const [resolved, env] = await Promise.all([
		resolveModel(workspaceId, effort),
		effectiveEnv(workspaceId),
	]);
	// How hard a Bot reasons, from Settings; written into the brief with the model, so the run keeps both.
	const level = levelOf(env.BOT_TEAMMATE_REASONING);
	const off = env.BOT_TEAMMATE_REASONING?.trim() === "off";
	if (resolved.source === "default")
		return { id: resolved.id, context: null, reasoning: off ? false : null, level, free: false };
	return {
		id: resolved.id,
		context: contextToSend(resolved.context),
		reasoning: off ? false : resolved.reasoning,
		level,
		free: resolved.free,
	};
}

/** Whether the next effort up would run on the model this one already does (a retry would gain nothing). */
export async function sameModelNext(workspaceId: string, effort: JobEffort): Promise<boolean> {
	const [now, next] = await Promise.all([
		runModel(workspaceId, effort),
		runModel(workspaceId, effort === "quick" ? "standard" : "deep"),
	]);
	return now.id === next.id;
}

/** For tests. */
export function forgetModelSettings(): void {
	cache.clear();
}
