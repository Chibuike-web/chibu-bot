import { record } from "./activity";
import { botRecordKey, getBot, isHq } from "./bot-record";
import { DEFAULT_BOT, defaultBotName } from "./default-bot";
import { newId } from "./ids";
import { looksSecret } from "./memory/store";
import { createDoc, deleteDoc, isConflict, listDocs, readDoc, updateDoc, writeDoc } from "./store";
import type { Bot } from "./types";
import { effectiveEnv } from "./settings/store";

export { getBot, HQ_BOT_ID, isHq } from "./bot-record";

const seedKey = (workspaceId: string) => `defaults/${workspaceId}/default-bot.json`;

/** A seed that has not finished after this long is assumed lost and retried. */
const STALE_SEED_MS = 10 * 60_000;

interface SeedRecord {
	readonly state: "seeding" | "seeded";
	readonly at: string;
	readonly botId?: string;
	/** Which seeding attempt wrote it, so an attempt can recognise its own claim. */
	readonly claim?: string;
}

export async function hireBot(input: {
	id?: string;
	workspaceId: string;
	hiredBy: string;
	name: string;
	role: string;
	persona: string;
	skills?: string[];
	intro?: Bot["intro"];
	/** Set when a Bot created this one at the operator's request. */
	createdBy?: { botId: string; name: string };
}): Promise<Bot> {
	const now = new Date().toISOString();
	const bot: Bot = {
		id: input.id ?? newId("bot"),
		workspaceId: input.workspaceId,
		name: input.name,
		role: input.role,
		persona: input.persona,
		skills: input.skills ?? [],
		playbook: [],
		status: "active",
		hiredBy: input.hiredBy,
		hiredAt: now,
		createdBy: input.createdBy ?? null,
		...(input.intro ? { intro: input.intro } : {}),
		updatedAt: now,
		stats: { jobsCompleted: 0, jobsFailed: 0 },
	};
	await createDoc(botRecordKey(bot.workspaceId, bot.id), bot);
	await record({
		workspaceId: bot.workspaceId,
		kind: "bot.hired",
		botId: bot.id,
		text:
			input.createdBy === undefined
				? `${bot.name} joined the team as ${bot.role}.`
				: `${bot.name} joined the team as ${bot.role}, created by ${input.createdBy.name}.`,
	});
	return bot;
}

const seededWorkspaces = new Set<string>();

export async function listBots(workspaceId: string): Promise<Bot[]> {
	if (!seededWorkspaces.has(workspaceId)) {
		await seedDefaultBot(workspaceId);
		seededWorkspaces.add(workspaceId);
	}
	const bots = await listDocs<Bot>(`bots/${workspaceId}/`);
	return bots.sort((left, right) => left.hiredAt.localeCompare(right.hiredAt));
}

/**
 * Every workspace starts with one generalist Bot, exactly once. Retiring it
 * later does not bring it back: the seed record, not the roster, says whether
 * seeding happened. The record is a create-only write, so concurrent processes
 * cannot both hire it.
 */
async function seedDefaultBot(workspaceId: string): Promise<void> {
	const seeding: SeedRecord = {
		state: "seeding",
		at: new Date().toISOString(),
		claim: newId("seed"),
	};
	const existing = await readDoc<SeedRecord>(seedKey(workspaceId));
	if (existing !== null) {
		const stalled =
			existing.value.state === "seeding" &&
			Date.now() - Date.parse(existing.value.at) > STALE_SEED_MS;
		if (!stalled) return;
	}
	try {
		await writeDoc(seedKey(workspaceId), seeding, existing?.version ?? null);
	} catch (error) {
		if (!isConflict(error)) throw error;
		// On Blob a claim that landed can come back as a conflict; only another attempt's claim means it is theirs.
		const now = await readDoc<SeedRecord>(seedKey(workspaceId));
		if (now?.value.claim !== seeding.claim) return;
	}

	const bots = await listDocs<Bot>(`bots/${workspaceId}/`);
	const name = defaultBotName(await effectiveEnv(workspaceId).catch(() => process.env));
	const named = bots.find((bot) => bot.name.toLowerCase() === name.toLowerCase());
	const bot = named ?? (await hireBot({ workspaceId, hiredBy: "system", ...DEFAULT_BOT, name }));
	const seeded: SeedRecord = { state: "seeded", at: new Date().toISOString(), botId: bot.id };
	await writeDoc(seedKey(workspaceId), seeded);
}

/** HQ is the team's chief of staff, addressed by that name: no Bot may take it. */
export const isReservedName = (name: string): boolean => name.trim().toLowerCase() === "hq";
export const RESERVED_NAME_REFUSAL = "HQ is taken: it is the team's chief of staff.";

/** Resolves "Ava", "ava", or `bot_k3f9x2` to one bot, the way a person would refer to it. */
export async function findBot(workspaceId: string, reference: string): Promise<Bot | null> {
	const direct = await getBot(workspaceId, reference);
	if (direct !== null) return direct;
	const needle = reference.trim().toLowerCase();
	const bots = await listBots(workspaceId);
	return bots.find((bot) => bot.name.toLowerCase() === needle) ?? null;
}

export async function patchBot(
	workspaceId: string,
	botId: string,
	patch: (bot: Bot) => Bot,
): Promise<Bot | null> {
	return updateDoc<Bot>(botRecordKey(workspaceId, botId), (current) =>
		current === null ? null : { ...patch(current), updatedAt: new Date().toISOString() },
	);
}

export const MAX_LESSONS = 40;
const MAX_LESSON_CHARS = 300;
const MIN_PERSONA_CHARS = 20;
const MAX_PERSONA_CHARS = 4_000;

/** Appends a durable lesson. Bounded, because the playbook is replayed into every brief. */
export async function teachBot(
	workspaceId: string,
	botId: string,
	lesson: string,
	limit = MAX_LESSONS,
): Promise<Bot | null> {
	const trimmed = lesson.trim();
	return patchBot(workspaceId, botId, (bot) => ({
		...bot,
		playbook: bot.playbook.includes(trimmed)
			? bot.playbook
			: [...bot.playbook, trimmed].slice(-limit),
	}));
}

/** One line added, reworded or removed: without `previous` it is new, without `text` it goes. */
export interface LineChange {
	readonly list: "instructions" | "playbook";
	readonly previous?: string;
	readonly text?: string;
	/** Where the line sits, so an undone removal goes back to its place. */
	readonly at?: number;
}

export type LineOutcome =
	| { readonly ok: true; readonly bot: Bot }
	| { readonly ok: false; readonly status: 400 | 404 | 409; readonly error: string };

function refuseLesson(bot: Bot, lessons: readonly string[], change: LineChange): string | null {
	const { text, previous } = change;
	if (text === undefined) return null;
	if (text.length < 10) return "Write a little more.";
	if (text.length > MAX_LESSON_CHARS) return `Keep a lesson under ${MAX_LESSON_CHARS} characters.`;
	if (looksSecret(text)) return "Passwords, codes and card numbers can't be saved here.";
	if (text !== previous && bot.playbook.includes(text)) return "This is already saved.";
	if (lessons.length > MAX_LESSONS)
		return `${bot.name}'s playbook is full. Delete a lesson to add another.`;
	return null;
}

function refuseInstruction(bot: Bot, lines: readonly string[], change: LineChange): string | null {
	const length = lines.join("\n").trim().length;
	if (length < MIN_PERSONA_CHARS)
		return change.text === undefined
			? "A Bot needs at least one instruction."
			: "Write a little more.";
	if (length > MAX_PERSONA_CHARS)
		return `${bot.name}'s instructions are full. Delete one to add another.`;
	return null;
}

/** Changes one lesson, or one line of the instructions, and leaves the rest as it is. */
export async function changeLine(
	workspaceId: string,
	botId: string,
	change: LineChange,
): Promise<LineOutcome> {
	const { list, previous, text, at } = change;
	let outcome: LineOutcome = {
		ok: false,
		status: 404,
		error: "This Bot is no longer on the team.",
	};
	await updateDoc<Bot>(botRecordKey(workspaceId, botId), (current) => {
		if (current === null) return null;
		const lines = list === "playbook" ? [...current.playbook] : current.persona.split("\n");
		if (previous === undefined) {
			if (text !== undefined) lines.splice(at ?? lines.length, 0, text);
		} else {
			const index = lines.indexOf(previous);
			if (index === -1) {
				outcome = {
					ok: false,
					status: 409,
					error: "This just changed somewhere else. Cancel to see it.",
				};
				return null;
			}
			if (text === undefined) lines.splice(index, 1);
			else lines[index] = text;
		}
		const error =
			list === "playbook"
				? refuseLesson(current, lines, change)
				: refuseInstruction(current, lines, change);
		if (error !== null) {
			outcome = { ok: false, status: 400, error };
			return null;
		}
		const updatedAt = new Date().toISOString();
		const bot: Bot =
			list === "playbook"
				? { ...current, playbook: lines, updatedAt }
				: { ...current, persona: lines.join("\n"), updatedAt };
		outcome = { ok: true, bot };
		return bot;
	});
	return outcome;
}

export async function retireBot(workspaceId: string, botId: string): Promise<void> {
	if (isHq(botId)) throw new Error("HQ runs the team and cannot be retired.");
	await deleteDoc(botRecordKey(workspaceId, botId));
}
