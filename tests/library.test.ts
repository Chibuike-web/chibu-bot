import { beforeEach, describe, expect, it, vi } from "vitest";

import { emptySessionView, foldEvents } from "eve/events";

import { createdPages, createsPage, type LibraryFile } from "../agent/lib/library";

type Route = {
	method: string;
	path: string;
	handler: (request: Request, args: unknown) => Promise<Response>;
};

const WORKSPACE = "default";

const file = (id: string, at: string): LibraryFile => ({
	kind: "file",
	id,
	name: `${id}.png`,
	mediaType: "image/png",
	job: "Compare CRM plans",
	at,
});

const hire = async () => {
	const { hireBot } = await import("../agent/lib/bots");
	return hireBot({
		workspaceId: WORKSPACE,
		hiredBy: "operator",
		name: "Atlas",
		role: "Generalist",
		persona: "Careful and brief.",
	});
};

const get = async (path: string, params: Record<string, string>) => {
	const ops = (await import("../agent/channels/ops")).default as unknown as { routes: Route[] };
	const route = ops.routes.find(
		(candidate) => candidate.method === "GET" && candidate.path === path,
	)!;
	return route.handler(new Request("http://localhost/bot/v1"), { params });
};

beforeEach(() => {
	vi.resetModules();
	vi.doUnmock("../agent/lib/connectors");
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	vi.stubEnv("VERCEL", "");
	vi.stubEnv("BOT_CONSOLE_OPEN", "");
	vi.stubEnv("NODE_ENV", "test");
});

describe("which calls make a page", () => {
	it.each(["notion__notion-create-pages", "atlassian__createConfluencePage", "linear__create_doc"])(
		"%s does",
		(name) => expect(createsPage(name)).toBe(true),
	);

	it.each([
		"notion__notion-update-page",
		"notion__notion-create-comment",
		"atlassian__getConfluencePage",
		"linear__create_issue",
	])("%s does not", (name) => expect(createsPage(name)).toBe(false));
});

describe("reading the pages out of an app's reply", () => {
	it("lists every page Notion made, by its title and address", () => {
		const output = {
			pages: [
				{ id: "1", url: "https://www.notion.so/1", properties: { title: "CRM plans compared" } },
				{ id: "2", url: "https://www.notion.so/2", properties: {} },
			],
		};
		const input = {
			pages: [{ properties: { title: "Ignored" } }, { properties: { title: "Launch plan" } }],
		};
		expect(createdPages(input, output, "Notion")).toEqual([
			{ name: "CRM plans compared", url: "https://www.notion.so/1" },
			{ name: "Launch plan", url: "https://www.notion.so/2" },
		]);
	});

	it("names a page in a Notion database by its first text, whatever the column is called", () => {
		const row = {
			url: "https://www.notion.so/1",
			properties: { Done: 0, Note: "Tabs are off centre", Area: "Panel", Status: "New" },
		};
		const titled = {
			url: "https://www.notion.so/2",
			properties: { Status: "New", title: "Launch plan" },
		};
		const unnamed = { url: "https://www.notion.so/3", properties: { Done: 0 } };
		expect(createdPages({}, { pages: [row, titled, unnamed] }, "Notion")).toEqual([
			{ name: "Tabs are off centre", url: "https://www.notion.so/1" },
			{ name: "Launch plan", url: "https://www.notion.so/2" },
			{ name: "Notion page", url: "https://www.notion.so/3" },
		]);
	});

	it("joins the two halves of a Confluence address", () => {
		const output = {
			title: "Onboarding guide",
			_links: { base: "https://example.atlassian.net/wiki", webui: "/spaces/HR/pages/1" },
		};
		expect(createdPages({}, output, "Atlassian")).toEqual([
			{ name: "Onboarding guide", url: "https://example.atlassian.net/wiki/spaces/HR/pages/1" },
		]);
	});

	it("leaves out a page it could not open safely", () => {
		expect(createdPages({}, { title: "No address" }, "Notion")).toEqual([]);
		expect(createdPages({}, { title: "Script", url: "javascript:alert(1)" }, "Notion")).toEqual([]);
		expect(createdPages({}, null, "Notion")).toEqual([]);
	});
});

describe("a Bot's Library", () => {
	it("lists the newest first and never the same item twice", async () => {
		const { addToLibrary, readLibrary } = await import("../agent/lib/library");
		await addToLibrary(WORKSPACE, "bot_a", [file("older", "2026-12-01T10:00:00.000Z")]);
		await addToLibrary(WORKSPACE, "bot_a", [file("newer", "2026-12-02T10:00:00.000Z")]);
		await addToLibrary(WORKSPACE, "bot_a", [file("newer", "2026-12-02T10:00:00.000Z")]);

		expect((await readLibrary(WORKSPACE, "bot_a")).map((item) => item.id)).toEqual([
			"newer",
			"older",
		]);
		expect(await readLibrary(WORKSPACE, "bot_b")).toEqual([]);
	});

	it("keeps the files saved before there was a Library, but not recordings of a run", async () => {
		const { assignJob, patchJob } = await import("../agent/lib/jobs");
		const { addToLibrary, readLibrary } = await import("../agent/lib/library");
		const bot = await hire();
		const job = await assignJob({
			workspaceId: WORKSPACE,
			botId: bot.id,
			requestedBy: "operator",
			title: "Renew the domain",
			brief: "Renew it.",
		});
		const saved = { bytes: 10, key: "artifacts/made-up", savedAt: "2026-12-01T10:00:00.000Z" };
		await patchJob(WORKSPACE, job.id, (current) => ({
			...current,
			artifacts: [
				{ ...saved, id: "art_receipt", name: "receipt.pdf", mediaType: "application/pdf" },
				{ ...saved, id: "art_recording", name: "run.webm", mediaType: "video/webm" },
			],
		}));

		const receipt = { id: "art_receipt", name: "receipt.pdf", job: "Renew the domain" };
		expect(await readLibrary(WORKSPACE, bot.id)).toMatchObject([receipt]);

		await addToLibrary(WORKSPACE, bot.id, [file("newer", "2026-12-02T10:00:00.000Z")]);
		expect(await readLibrary(WORKSPACE, bot.id)).toMatchObject([{ id: "newer" }, receipt]);
	});

	it("is served for a Bot that exists, and refused for one that does not", async () => {
		const { addToLibrary } = await import("../agent/lib/library");
		const bot = await hire();
		await addToLibrary(WORKSPACE, bot.id, [file("shot", "2026-12-01T10:00:00.000Z")]);

		const found = await get("/bot/v1/bots/:botId/library", { botId: bot.id });
		expect(await found.json()).toMatchObject({ items: [{ id: "shot" }] });
		const missing = await get("/bot/v1/bots/:botId/library", { botId: "bot_gone" });
		expect(missing.status).toBe(404);
	}, 120_000);
});

describe("a page made in a connected app", () => {
	const settle = async (outcome: "completed" | "failed") => {
		const connector = {
			name: "notion",
			label: "Notion",
			catalog: "notion",
			url: "https://mcp.notion.com/mcp",
		};
		vi.doMock("../agent/lib/connectors", () => ({ listConnectors: async () => [connector] }));
		const hook = (await import("../agent/hooks/library")).default;
		const auth = {
			principalId: "operator",
			principalType: "user",
			authenticator: "test",
			attributes: { workspaceId: WORKSPACE, room: "desk" },
		};
		const place = (event: object, line: number) => ({
			...event,
			meta: { position: { line, index: 0 }, at: "2026-12-29T10:00:00.000Z" },
		});
		const scope = { turnId: "t", runId: "r1" };
		const requested = {
			type: "call.requested",
			data: {
				callId: "call_1",
				owner: { runId: "r1" },
				capability: { kind: "tool", name: "notion__notion-create-pages" },
				input: { pages: [{ properties: { title: "CRM plans compared" } }] },
			},
			scope,
		};
		const view = foldEvents(emptySessionView(), [place(requested, 0) as never]);
		const output = { pages: [{ id: "1", url: "https://www.notion.so/1" }] };
		const event = { type: "call.settled", data: { callId: "call_1", outcome, output }, scope };
		await hook.events?.["call.settled"]?.(
			place(event, 1) as never,
			{
				view,
				now: new Date("2026-12-29T10:00:00.000Z"),
				session: { id: "sess", auth: { current: auth, initiator: auth } },
			} as never,
		);
		const { HQ_BOT_ID } = await import("../agent/lib/bot-record");
		const { readLibrary } = await import("../agent/lib/library");
		return readLibrary(WORKSPACE, HQ_BOT_ID);
	};

	it("is listed with its app and address, and told to the feed", async () => {
		expect(await settle("completed")).toMatchObject([
			{
				kind: "page",
				name: "CRM plans compared",
				url: "https://www.notion.so/1",
				app: { label: "Notion", catalog: "notion" },
			},
		]);
		const { recentActivity } = await import("../agent/lib/activity");
		const [told] = await recentActivity(WORKSPACE, { limit: 1 });
		expect(told?.text).toBe('Created "CRM plans compared" in Notion.');
	});

	it("is not listed when the app refused it", async () => {
		expect(await settle("failed")).toEqual([]);
	});
});

describe("opening a saved file", () => {
	it.each([
		["shot.png", "image/png", "image/png", "inline"],
		["receipt.pdf", "application/pdf", "application/pdf", "inline"],
		["prices.csv", "text/csv", "text/plain; charset=utf-8", "inline"],
		["notes.md", "text/markdown", "text/plain; charset=utf-8", "inline"],
		["page.html", "text/html", "application/octet-stream", "attachment"],
		["logo.svg", "image/svg+xml", "application/octet-stream", "attachment"],
	])(
		"%s (%s) is sent as %s, %s",
		async (name, mediaType, type, disposition) => {
			const { saveArtifact } = await import("../agent/lib/artifacts");
			const artifact = await saveArtifact({
				workspaceId: WORKSPACE,
				name,
				mediaType,
				bytes: new TextEncoder().encode("made up"),
			});
			const response = await get("/bot/v1/artifacts/:artifactId", { artifactId: artifact.id });
			expect(response.headers.get("content-type")).toBe(type);
			expect(response.headers.get("content-disposition")).toMatch(new RegExp(`^${disposition};`));
		},
		120_000,
	);
});
