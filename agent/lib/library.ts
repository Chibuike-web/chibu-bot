import { recentActivity } from "./activity";
import { words } from "./catalog";
import { listJobs } from "./jobs";
import { readDoc, updateDoc } from "./store";

interface Saved {
	readonly id: string;
	readonly name: string;
	readonly job: string | null;
	readonly at: string;
}

export interface LibraryFile extends Saved {
	readonly kind: "file";
	readonly mediaType: string;
}

export interface LibraryPage extends Saved {
	readonly kind: "page";
	readonly url: string;
	readonly app: { readonly label: string; readonly catalog: string | null; readonly url: string };
}

export type LibraryItem = LibraryFile | LibraryPage;

const libraryKey = (workspaceId: string, botId: string) => `library/${workspaceId}/${botId}.json`;

async function earlierFiles(workspaceId: string, botId: string): Promise<LibraryFile[]> {
	const [jobs, events] = await Promise.all([
		listJobs(workspaceId, { botId, limit: Infinity }),
		recentActivity(workspaceId, { botId, limit: 500 }),
	]);
	const onJobs = jobs.flatMap((job) =>
		job.artifacts
			.filter((artifact) => artifact.mediaType !== "video/webm")
			.map((artifact): LibraryFile => ({
				kind: "file",
				id: artifact.id,
				name: artifact.name,
				mediaType: artifact.mediaType,
				job: job.title,
				at: artifact.savedAt,
			})),
	);
	const inChat = events.flatMap((event): LibraryFile[] => {
		const { artifactId, name, mediaType } = event.data ?? {};
		if (event.kind !== "job.artifact" || event.jobId !== null) return [];
		if (typeof artifactId !== "string" || typeof name !== "string") return [];
		return [
			{
				kind: "file",
				id: artifactId,
				name,
				mediaType: typeof mediaType === "string" ? mediaType : "application/octet-stream",
				job: null,
				at: event.at,
			},
		];
	});
	return [...onJobs, ...inChat];
}

export async function readLibrary(workspaceId: string, botId: string): Promise<LibraryItem[]> {
	const stored = await readDoc<LibraryItem[]>(libraryKey(workspaceId, botId));
	const items = stored?.value ?? (await earlierFiles(workspaceId, botId));
	return items.toSorted((left, right) => right.at.localeCompare(left.at));
}

export async function addToLibrary(
	workspaceId: string,
	botId: string,
	items: readonly LibraryItem[],
): Promise<void> {
	const key = libraryKey(workspaceId, botId);
	const earlier = (await readDoc(key)) === null ? await earlierFiles(workspaceId, botId) : [];
	await updateDoc<LibraryItem[]>(key, (current) => {
		const kept = current ?? earlier;
		const added = items.filter((item) => !kept.some((existing) => existing.id === item.id));
		if (current !== null && added.length === 0) return null;
		return [...kept, ...added];
	});
}

const PAGE_WORDS = ["page", "pages", "doc", "docs", "document", "content"];

export function createsPage(toolName: string): boolean {
	const named = words(toolName);
	return named.includes("create") && PAGE_WORDS.includes(named.at(-1) ?? "");
}

type Fields = Readonly<Record<string, unknown>>;

const fieldsOf = (value: unknown): Fields =>
	typeof value === "object" && value !== null ? (value as Fields) : {};

const text = (value: unknown): string | null =>
	typeof value === "string" && value.trim() !== "" ? value.trim() : null;

/** A Notion database can call its title column anything, and the reply doesn't say which one it is. */
function titleOf(page: Fields): string | null {
	const properties = fieldsOf(page.properties);
	const firstText = Object.values(properties).find((value) => text(value) !== null);
	return text(page.title) ?? text(properties.title) ?? text(firstText);
}

function addressOf(page: Fields): string | null {
	const links = fieldsOf(page._links);
	const confluence = `${text(links.base) ?? ""}${text(links.webui) ?? ""}`;
	const address = text(page.url) ?? text(page.webUrl) ?? text(page.html_url) ?? confluence;
	return address.startsWith("https://") ? address : null;
}

export function createdPages(
	input: unknown,
	output: unknown,
	appLabel: string,
): { name: string; url: string }[] {
	const { pages: asked } = fieldsOf(input);
	const { pages: made } = fieldsOf(output);
	const requests = Array.isArray(asked) ? asked : [input];
	const replies = Array.isArray(made) ? made : [output];
	return replies.flatMap((reply, index) => {
		const url = addressOf(fieldsOf(reply));
		if (url === null) return [];
		const name = titleOf(fieldsOf(reply)) ?? titleOf(fieldsOf(requests[index]));
		return [{ name: name ?? `${appLabel} page`, url }];
	});
}
