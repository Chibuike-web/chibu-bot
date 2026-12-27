import { beforeEach, describe, expect, it, vi } from "vitest";
import { dynamicEvaluate } from "../node_modules/eve/dist/src/dynamic/definition.js";

/**
 * HQ doing work itself, in its own chat, with no job and no Bot: the same tools
 * and the same approvals a Bot has. The store is the in-memory one; the email
 * relay and the browser are stand-ins.
 */

const state = vi.hoisted(() => new Map<string, unknown>());
const calls = vi.hoisted(() => new Map<string, { name: string; input: unknown }>());
const seen = vi.hoisted(() => ({ browser: [] as string[][] }));

vi.mock("eve/context", () => ({
	defineState: (name: string, initial: () => unknown) => ({
		get: () => (state.has(name) ? state.get(name) : initial()),
		update: (next: (current: unknown) => unknown) =>
			state.set(name, next(state.has(name) ? state.get(name) : initial())),
	}),
}));
vi.mock("eve/events", async (original) => ({
	...(await original<typeof import("eve/events")>()),
	call: (_view: unknown, callId: string) => calls.get(callId),
}));
vi.mock("../agent/lib/computer-backup", () => ({
	ensureComputerRestored: vi.fn(async () => undefined),
	checkpointComputer: vi.fn(async () => undefined),
}));
vi.mock("../agent/lib/hands", async (original) => ({
	...(await original<typeof import("../agent/lib/hands")>()),
	toolHands: vi.fn(async () => ({ identity: { sync: async () => undefined } })),
}));
vi.mock("../agent/subagents/teammate/lib/browser", async (original) => ({
	...(await original<typeof import("../agent/subagents/teammate/lib/browser")>()),
	browser: vi.fn(async (_ctx: unknown, args: string[]) => {
		seen.browser.push(args);
		return { ok: true, output: '- heading "Inbox"', data: null };
	}),
}));

vi.setConfig({ testTimeout: 60_000 });

const WORKSPACE = "wsh";
const PARENT = { callId: "call_run", sessionId: "sess_hq", turn: { id: "t", sequence: 0 } };

const ctxFor = (
	options: {
		turn?: string;
		room?: string;
		parent?: object;
		files?: Record<string, Uint8Array>;
	} = {},
) =>
	({
		session: {
			id: options.parent === undefined ? "sess_hq" : "sess_child",
			...(options.parent === undefined ? {} : { parent: options.parent }),
			auth: {
				current: {
					principalId: "operator",
					principalType: "user",
					authenticator: "test",
					attributes: { workspaceId: WORKSPACE, room: options.room ?? "desk" },
				},
				initiator: null,
			},
			turn: { id: options.turn ?? "turn_1", sequence: 1 },
		},
		callId: "call_1",
		view: {},
		abortSignal: new AbortController().signal,
		getSandbox: async () => ({
			readBinaryFile: async ({ path }: { path: string }) => options.files?.[path] ?? null,
		}),
	}) as never;

type Offered = {
	deferred?: boolean;
	availableInSubagents?: boolean;
	execute: (input: unknown, ctx: never) => Promise<Record<string, unknown>>;
};
type Hook = { events: Record<string, (event: unknown, ctx: never) => unknown> };

const offered = async (name: string) =>
	(await dynamicEvaluate((await import(`../agent/tools/${name}.ts`)).default)(ctxFor())) as any;

const workTools = async (): Promise<Record<string, Offered>> => ({
	...(await offered("browser")),
	send_email: await offered("send_email"),
	save_artifact: await offered("save_artifact"),
});

/** The tools whose descriptions go out with this request. */
const listed = async () =>
	Object.entries(await workTools())
		.filter(([, tool]) => !tool.deferred)
		.map(([name]) => name);

const need = async (groups: Partial<Record<"browser" | "email" | "files", boolean>>) => {
	const { turnCapabilities } = await import("../agent/lib/turn-tools");
	turnCapabilities.update((current) => ({ ...current, ...groups }));
};

beforeEach(() => {
	vi.resetModules();
	state.clear();
	calls.clear();
	seen.browser = [];
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_EMAIL_WEBHOOK", "https://relay.example/send");
});

describe("HQ's work tools load when a request needs them", () => {
	it("sends none of their descriptions otherwise, and keeps every one callable in HQ's own chat", async () => {
		expect(await listed()).toEqual([]);
		const tools = Object.values(await workTools());
		expect(tools).toHaveLength(17);
		for (const tool of tools) {
			expect(tool.execute).toBeTypeOf("function");
			expect(tool.availableInSubagents).toBe(false);
		}
	});

	it("lists only the kind asked for, and the page tools once a page is open", async () => {
		await need({ email: true });
		expect(await listed()).toEqual(["send_email"]);
		await need({ email: false, browser: true });
		expect(await listed()).toEqual(["browse", "request_takeover"]);

		calls.set("call_1", { name: "browse", input: {} });
		const tabs = (await import("../agent/hooks/tabs")).default as unknown as Hook;
		await tabs.events["call.settled"]!({ data: { callId: "call_1" } }, ctxFor());
		expect(await listed()).toHaveLength(15);
	});
});

describe("HQ sends an email itself", () => {
	const EMAIL = { to: ["ana@example.com"], subject: "Friday", body: "See you at 10." };
	const relay = () => {
		const send = vi.fn(
			async (_url: string, _init: RequestInit) =>
				new Response(JSON.stringify({ id: "msg_1" }), { status: 202 }),
		);
		vi.stubGlobal("fetch", send);
		return send;
	};

	it("asks a person every time, then sends once, with no job for anyone", async () => {
		const send = relay();
		const tool = await offered("send_email");
		expect(await tool.approval.request({ toolName: "send_email", approvedTools: new Set() })).toBe(
			"user-approval",
		);
		expect(send).not.toHaveBeenCalled();

		expect(await tool.execute(EMAIL, ctxFor())).toMatchObject({ sent: true });
		// The same step replayed sends nothing more.
		expect(await tool.execute(EMAIL, ctxFor())).toMatchObject({ sent: true });
		expect(send).toHaveBeenCalledTimes(1);
		expect(JSON.parse(String(send.mock.calls[0]?.[1].body))).toMatchObject({ jobId: null });

		const { listOpenJobs } = await import("../agent/lib/jobs");
		expect(await listOpenJobs(WORKSPACE)).toEqual([]);
	});

	it("sends the same words again when a later message asks for it", async () => {
		const send = relay();
		const tool = await offered("send_email");
		await tool.execute(EMAIL, ctxFor());
		await tool.execute(EMAIL, ctxFor({ turn: "turn_2" }));
		expect(send).toHaveBeenCalledTimes(2);
	});

	it("sends nothing from the chat of a Bot paused while the approval waited", async () => {
		const send = relay();
		const { hireBot, patchBot } = await import("../agent/lib/bots");
		const { roomForBot } = await import("../agent/lib/rooms");
		const bot = await hireBot({
			workspaceId: WORKSPACE,
			hiredBy: "operator",
			name: "Ava",
			role: "Follow-up",
			persona: "Warm and brief.",
		});
		const tool = await offered("send_email");
		const ctx = ctxFor({ room: roomForBot(bot.id) });
		await patchBot(WORKSPACE, bot.id, (current) => ({ ...current, status: "paused" }));
		expect(await tool.execute(EMAIL, ctx)).toMatchObject({ sent: false, reason: "paused" });
		expect(send).not.toHaveBeenCalled();

		await patchBot(WORKSPACE, bot.id, (current) => ({ ...current, status: "active" }));
		expect(await tool.execute(EMAIL, ctx)).toMatchObject({ sent: true });
	});

	it("still refuses a Bot at work that has not read its job", async () => {
		const send = relay();
		const tool = (await import("../agent/subagents/teammate/tools/send_email"))
			.default as unknown as Offered;
		expect(await tool.execute(EMAIL, ctxFor({ parent: PARENT }))).toMatchObject({
			sent: false,
			reason: "unbound",
		});
		expect(send).not.toHaveBeenCalled();
	});
});

it("HQ saves a file, and the feed says HQ did", async () => {
	const path = "/workspace/shared/notes.md";
	const tool = await offered("save_artifact");
	const files = { [path]: new TextEncoder().encode("# Notes") };
	expect(await tool.execute({ path }, ctxFor({ files }))).toMatchObject({
		saved: true,
		artifact: { name: "notes.md", mediaType: "text/markdown" },
	});
	const { recentActivity } = await import("../agent/lib/activity");
	expect(await recentActivity(WORKSPACE, { limit: 5 })).toMatchObject([
		{ kind: "job.artifact", botId: "hq", jobId: null },
	]);
});

it("HQ asks a person to take over from its own chat, and carries on when they hand back", async () => {
	const screens = await import("../agent/lib/computer/screens");
	const { n } = await screens.allocateScreen(WORKSPACE, "hq");
	const { request_takeover: takeover } = await offered("browser");
	const input = { reason: "Sign in to Gmail." };
	expect(await takeover.execute(input, ctxFor())).toMatchObject({ handedBack: false });

	await screens.bindSession({
		sessionId: "sess_hq",
		workspaceId: WORKSPACE,
		botId: "hq",
		jobId: null,
		n,
		targetId: "tab_hq",
	});
	calls.set("call_1", { name: "request_takeover", input });
	const hook = (await import("../agent/hooks/handover")).default as unknown as Hook;
	await hook.events["interaction.opened"]!(
		{
			data: {
				interactionId: "ask_1",
				request: { kind: "approval" },
				subject: { callId: "call_1" },
			},
		},
		ctxFor(),
	);
	expect((await screens.teamScreen(WORKSPACE))?.handovers).toMatchObject([
		{
			reason: "Sign in to Gmail.",
			room: "desk",
			botId: "hq",
			jobId: null,
			targetId: "tab_hq",
		},
	]);
	// Another Bot asks at the same moment, and the person moves on to it.
	await screens.addHandover(n, {
		reason: "Sign in to the shop.",
		url: null,
		at: new Date().toISOString(),
		room: "bot-bot_shop",
		requestId: "ask_2",
		jobId: null,
		botId: "bot_shop",
		sessionId: "sess_shop",
	});

	expect(await takeover.execute(input, ctxFor())).toMatchObject({
		handedBack: true,
		page: '- heading "Inbox"',
	});
	expect((await screens.teamScreen(WORKSPACE))?.handovers).toMatchObject([{ requestId: "ask_2" }]);
	expect(seen.browser).toEqual([["snapshot", "-i"]]);
	// The sign-in they just did is backed up: no job will do it for a chat.
	const { checkpointComputer } = await import("../agent/lib/computer-backup");
	expect(checkpointComputer).toHaveBeenCalledTimes(1);
});

it("leaves the browser with a person who moved on to another Bot's request", async () => {
	const screens = await import("../agent/lib/computer/screens");
	const { n } = await screens.allocateScreen(WORKSPACE, "hq");
	await screens.bindSession({
		sessionId: "sess_hq",
		workspaceId: WORKSPACE,
		botId: "hq",
		jobId: null,
		n,
	});
	const at = new Date().toISOString();
	const asked = { reason: "Sign in.", url: null, at, jobId: null };
	await screens.addHandover(n, {
		...asked,
		room: "desk",
		requestId: "ask_1",
		botId: "hq",
		sessionId: "sess_hq",
	});
	await screens.addHandover(n, {
		...asked,
		room: "bot-bot_shop",
		requestId: "ask_2",
		botId: "bot_shop",
		sessionId: "sess_shop",
	});
	const until = new Date(Date.now() + 60_000).toISOString();
	await screens.setControl(n, { by: "operator", since: at, until, requestId: "task_1:ask_2" });

	const { request_takeover: takeover } = await offered("browser");
	expect(await takeover.execute({ reason: "Sign in to Gmail." }, ctxFor())).toMatchObject({
		handedBack: true,
		page: null,
		note: expect.stringContaining("another Bot's request"),
	});
	expect(await screens.teamScreen(WORKSPACE)).toMatchObject({
		control: { requestId: "task_1:ask_2" },
		handovers: [{ requestId: "ask_2" }],
	});
});

it("a chat gets the computer's files back whenever it was replaced, not only the first time", async () => {
	const { browser } = await vi.importActual<
		typeof import("../agent/subagents/teammate/lib/browser")
	>("../agent/subagents/teammate/lib/browser");
	const screens = await import("../agent/lib/computer/screens");
	const { ensureComputerRestored } = await import("../agent/lib/computer-backup");
	const { n } = await screens.allocateScreen(WORKSPACE, "hq");
	// A person at the controls stops each action just after the restore.
	const since = new Date().toISOString();
	const until = new Date(Date.now() + 60_000).toISOString();
	await screens.setControl(n, { by: "operator", since, until, requestId: null });
	await browser(ctxFor(), ["reload"]);
	await browser(ctxFor(), ["reload"]);
	expect(ensureComputerRestored).toHaveBeenCalledTimes(2);
	expect(await screens.sessionBinding(WORKSPACE, "sess_hq")).toMatchObject({
		botId: "hq",
		jobId: null,
	});
});
