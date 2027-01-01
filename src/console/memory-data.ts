import { api, isRecord } from "./api";

type Slot = "profile" | "team" | "craft";

interface Source {
	readonly who: "hq" | "bot" | "you" | "auto" | "import";
}

interface Entry {
	readonly id: string;
	readonly text: string;
	readonly source: Source;
	readonly at: string;
	readonly pinned: boolean;
	readonly lastRecalledAt: string | null;
	readonly lastConfirmedAt?: string | null;
	readonly retired?: { readonly at: string } | null;
}

interface FieldDefinition {
	readonly key: string;
	readonly label: string;
}

interface SlotView {
	readonly slot: Slot;
	readonly label: string;
	readonly maxEntries: number;
	readonly entries: readonly Entry[];
	readonly fieldDefinitions: readonly FieldDefinition[];
	readonly fields: Readonly<Record<string, { readonly value: string }>>;
}

interface BotView {
	readonly id: string;
	readonly name: string;
	readonly persona: string;
	readonly playbook: readonly string[];
	readonly playbookFull: boolean;
}

interface Recipe {
	readonly id: string;
	readonly name: string;
	readonly brief: string;
}

export interface MemoryView {
	readonly slots: readonly SlotView[];
	readonly bots: readonly BotView[];
	readonly recipes: readonly Recipe[];
}

interface Remembered {
	readonly key: string;
	readonly text: string;
	readonly slot: Slot;
	readonly id: string;
	readonly pinned: boolean;
}

type MemoryItem = Remembered & { readonly kind: "memory" };
type OlderItem = Remembered & { readonly kind: "older" };

interface DetailItem {
	readonly kind: "detail";
	readonly key: string;
	readonly text: string;
	readonly slot: Slot;
	readonly field: FieldDefinition;
}

interface LineItem {
	readonly kind: "instruction" | "lesson";
	readonly key: string;
	readonly text: string;
	readonly botId: string;
	/** The stored line, with any list marker `text` leaves out. */
	readonly line: string;
	readonly at: number;
}

interface RecipeItem {
	readonly kind: "recipe";
	readonly key: string;
	readonly text: string;
	readonly recipe: Recipe;
}

export type Item = MemoryItem | OlderItem | DetailItem | LineItem | RecipeItem;

export type List = {
	readonly key: string;
	readonly title: string | null;
	readonly items: readonly Item[];
} & (
	| {
			readonly kind: "memory";
			readonly slot: Slot;
			readonly freeFields: readonly FieldDefinition[];
			/** What to say instead of opening a new row; null while there is room. */
			readonly full: string | null;
	  }
	| {
			readonly kind: "instruction" | "lesson";
			readonly botId: string;
			readonly full: string | null;
	  }
	| { readonly kind: "recipe" | "older" }
);

export interface MemorySection {
	readonly id: string;
	readonly label: string;
	readonly lists: readonly List[];
	/** Shown in place of the lists when there is nothing in them. */
	readonly empty: string | null;
}

export interface Edit {
	readonly list: List;
	/** Null while adding. */
	readonly item: Item | null;
	/** The detail being added or changed. */
	readonly field: FieldDefinition | null;
	readonly draft: string;
	readonly saving: boolean;
	readonly error: string | null;
	/** What the memory says now, when someone else changed it during the edit. */
	readonly current: string | null;
}

export interface Reply {
	readonly ok: boolean;
	/** A sentence for the person; null when the request itself failed. */
	readonly error: string | null;
	readonly body: Record<string, unknown>;
}

const FADE_AFTER_MS = 90 * 24 * 60 * 60 * 1000;
const LIST_MARKER = /^\s*(?:[-*•]|\d+[.)]|#{1,6})\s+/;

function isOlder(entry: Entry): boolean {
	if (entry.retired) return true;
	if (entry.pinned) return false;
	const lastNeeded = Math.max(
		Date.parse(entry.at),
		Date.parse(entry.lastRecalledAt ?? entry.at),
		Date.parse(entry.lastConfirmedAt ?? entry.at),
	);
	return Date.now() - lastNeeded > FADE_AFTER_MS;
}

function remembered(slot: Slot, entry: Entry): Remembered {
	return { key: entry.id, text: entry.text, slot, id: entry.id, pinned: entry.pinned };
}

function memoryList(view: SlotView): List {
	const details: DetailItem[] = [];
	const freeFields: FieldDefinition[] = [];
	for (const field of view.fieldDefinitions) {
		const saved = view.fields[field.key];
		if (saved === undefined) freeFields.push(field);
		else
			details.push({
				kind: "detail",
				key: `${view.slot}:${field.key}`,
				text: saved.value,
				slot: view.slot,
				field,
			});
	}
	const entries = view.entries.filter((entry) => !isOlder(entry));
	const pinnedFirst = entries.toSorted((left, right) => Number(right.pinned) - Number(left.pinned));
	const memories = pinnedFirst.map((entry): MemoryItem => ({
		kind: "memory",
		...remembered(view.slot, entry),
	}));
	return {
		kind: "memory",
		key: view.slot,
		title: view.label,
		slot: view.slot,
		items: [...details, ...memories],
		freeFields,
		full:
			entries.length >= view.maxEntries ? "Memory is full. Forget something to add more." : null,
	};
}

function lineItems(
	kind: "instruction" | "lesson",
	botId: string,
	lines: readonly string[],
): readonly LineItem[] {
	const items: LineItem[] = [];
	lines.forEach((line, at) => {
		if (line.trim() === "") return;
		const earlier = items.filter((item) => item.line === line).length;
		items.push({
			kind,
			key: `${botId}:${kind}:${earlier}:${line}`,
			text: line.replace(LIST_MARKER, "").trim(),
			botId,
			line,
			at,
		});
	});
	return items;
}

export function sectionsOf(view: MemoryView): readonly MemorySection[] {
	const older = view.slots
		.flatMap((slot) => slot.entries.filter(isOlder).map((entry) => ({ slot: slot.slot, entry })))
		.toSorted((left, right) =>
			(right.entry.retired?.at ?? right.entry.at).localeCompare(
				left.entry.retired?.at ?? left.entry.at,
			),
		);
	return [
		{ id: "everyone", label: "Everyone", lists: view.slots.map(memoryList), empty: null },
		{
			id: "recipes",
			label: "Recipes",
			lists: [
				{
					kind: "recipe",
					key: "recipes",
					title: null,
					items: view.recipes.map((recipe) => ({
						kind: "recipe",
						key: recipe.id,
						text: recipe.name,
						recipe,
					})),
				},
			],
			empty: "No recipes yet",
		},
		{
			id: "older",
			label: "Older memories",
			lists: [
				{
					kind: "older",
					key: "older",
					title: null,
					items: older.map(({ slot, entry }) => ({ kind: "older", ...remembered(slot, entry) })),
				},
			],
			empty: "No older memories",
		},
		...view.bots.map((bot): MemorySection => ({
			id: bot.id,
			label: bot.name,
			lists: [
				{
					kind: "instruction",
					key: `${bot.id}:instructions`,
					title: "Instructions",
					botId: bot.id,
					items: lineItems("instruction", bot.id, bot.persona.split("\n")),
					full: null,
				},
				{
					kind: "lesson",
					key: `${bot.id}:playbook`,
					title: "Playbook",
					botId: bot.id,
					items: lineItems("lesson", bot.id, bot.playbook),
					full: bot.playbookFull
						? `${bot.name}'s playbook is full. Delete a lesson to add another.`
						: null,
				},
			],
			empty: null,
		})),
	];
}

async function request(path: string, method = "GET", change?: object): Promise<Reply> {
	try {
		const response = await api(path, {
			method,
			body: change === undefined ? undefined : JSON.stringify(change),
		});
		const answer: unknown = await response.json().catch(() => null);
		const body = isRecord(answer) ? answer : {};
		const refused = response.status >= 400 && response.status < 500;
		return {
			ok: response.ok,
			error: refused && typeof body.error === "string" ? body.error : null,
			body,
		};
	} catch {
		return { ok: false, error: null, body: {} };
	}
}

export async function loadMemory(): Promise<MemoryView | null> {
	const [memory, recipes] = await Promise.all([
		request("/bot/v1/memory"),
		request("/bot/v1/recipes"),
	]);
	if (!memory.ok || !recipes.ok) return null;
	return { ...memory.body, ...recipes.body } as unknown as MemoryView;
}

const memoryPath = (item: Remembered) =>
	`/bot/v1/memory/${item.slot}/${encodeURIComponent(item.id)}`;

function setDetail(slot: Slot, field: string, value: string): Promise<Reply> {
	return request(`/bot/v1/memory/${slot}/fields`, "POST", { field, value });
}

function changeLine(
	kind: "instruction" | "lesson",
	botId: string,
	change: { readonly previous?: string; readonly text?: string; readonly at?: number },
): Promise<Reply> {
	return request(`/bot/v1/bots/${encodeURIComponent(botId)}/lines`, "PATCH", {
		...change,
		list: kind === "lesson" ? "playbook" : "instructions",
	});
}

export function saveEdit({ list, item, field, current }: Edit, text: string): Promise<Reply> {
	if (list.kind === "memory" && field !== null) return setDetail(list.slot, field.key, text);
	if (item?.kind === "memory")
		return request(memoryPath(item), "PATCH", { text, previous: current ?? item.text });
	if (item?.kind === "instruction" || item?.kind === "lesson") {
		const marker = LIST_MARKER.exec(item.line)?.[0] ?? "";
		return changeLine(item.kind, item.botId, { previous: item.line, text: marker + text });
	}
	if (list.kind === "memory") return request(`/bot/v1/memory/${list.slot}`, "POST", { text });
	if (list.kind === "instruction" || list.kind === "lesson") {
		const last = list.items.at(-1);
		const isBulleted = last?.kind === "instruction" && last.line.startsWith("- ");
		return changeLine(list.kind, list.botId, { text: isBulleted ? `- ${text}` : text });
	}
	throw new Error(`Nothing can be written in ${list.key}.`);
}

export function removeItem(item: Item): Promise<Reply> {
	switch (item.kind) {
		case "memory":
			return request(memoryPath(item), "PATCH", { setAside: true });
		case "older":
			return request(memoryPath(item), "DELETE");
		case "detail":
			return setDetail(item.slot, item.field.key, "");
		case "instruction":
		case "lesson":
			return changeLine(item.kind, item.botId, { previous: item.line });
		case "recipe":
			return request(`/bot/v1/recipes/${encodeURIComponent(item.recipe.id)}`, "DELETE");
	}
}

/** Puts back what `removeItem` took away. An older memory is gone for good, so it has no way back. */
export function restoreItem(item: Exclude<Item, { kind: "older" }>): Promise<Reply> {
	switch (item.kind) {
		case "memory":
			return bringBack(item);
		case "detail":
			return setDetail(item.slot, item.field.key, item.text);
		case "instruction":
		case "lesson":
			return changeLine(item.kind, item.botId, { text: item.line, at: item.at });
		case "recipe":
			return request("/bot/v1/recipes", "POST", item.recipe);
	}
}

export const bringBack = (item: Remembered) => request(memoryPath(item), "PATCH", { revive: true });

export const setAside = (item: Remembered) =>
	request(memoryPath(item), "PATCH", { setAside: true });

export const setPinned = (item: Remembered, pinned: boolean) =>
	request(memoryPath(item), "PATCH", { pinned });

/** Moves a lesson from one Bot's playbook to what everyone knows. */
export async function shareLesson(lesson: LineItem): Promise<Reply> {
	const shared = await request("/bot/v1/memory/craft", "POST", { text: lesson.text });
	if (!shared.ok && shared.body.duplicate !== true) return shared;
	const removed = await removeItem(lesson);
	return { ...removed, body: shared.body };
}

export async function unshareLesson(lesson: LineItem, shared: Reply): Promise<Reply> {
	const restored = await restoreItem(lesson);
	const entry = shared.body.entry;
	if (!restored.ok || !isRecord(entry)) return restored;
	return request(`/bot/v1/memory/craft/${encodeURIComponent(String(entry.id))}`, "DELETE");
}
