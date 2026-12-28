import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Access } from "../agent/lib/access";

const access = { workspaceId: "default", user: "operator" } as Access;
const never = () => new Promise<never>(() => undefined);
let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bot-take-control-"));
	vi.resetModules();
	vi.stubEnv("BOT_DATA_DIR", dir);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.doUnmock("../agent/lib/computer/control");
	vi.doUnmock("../agent/lib/hands");
	vi.doUnmock("../agent/lib/computer-backup");
	vi.doUnmock("../agent/lib/run-guard");
	vi.doUnmock("../agent/lib/session");
	vi.doUnmock("../agent/lib/computer/screens");
	vi.doUnmock("../agent/subagents/teammate/lib/browser");
	vi.doUnmock("../agent/subagents/teammate/lib/journal");
	vi.resetModules();
	rmSync(dir, { recursive: true, force: true });
});

it("takes and returns control without waiting for a slow computer", async () => {
	vi.doMock("../agent/lib/computer/control", () => ({
		computerControl: () => ({ availability: never }),
	}));
	const { releaseControl, takeControl } = await import("../agent/lib/computer/http");
	const { HQ_SCREEN_USER, teamScreen } = await import("../agent/lib/computer/screens");
	const waitUntil = vi.fn();
	const request = new Request("http://localhost/bot/v1/bots/hq/computer/control", {
		method: "POST",
		body: "{}",
	});

	const taken = await takeControl(request, access, HQ_SCREEN_USER);
	expect(taken.status).toBe(200);
	expect((await teamScreen("default"))?.control?.by).toBe("operator");

	const returned = await releaseControl(access, HQ_SCREEN_USER, { handBack: true }, waitUntil);
	expect(returned.status).toBe(200);
	expect((await teamScreen("default"))?.control).toBeNull();
	expect(waitUntil).toHaveBeenCalledTimes(1);
}, 30_000);

it("says why the browser did not start, or that it is still starting, once control is taken", async () => {
	const ensure = vi.fn(async (): Promise<{ started: boolean }> => {
		throw new Error("The browser did not start.");
	});
	const activate = vi.fn(async () => ({ ok: true }));
	const open = vi.fn(async () => undefined);
	vi.doMock("../agent/lib/computer/control", () => ({
		computerControl: () => ({
			availability: async () => ({ state: "running" }),
			io: async () => ({}),
			gatewayUrl: async () => "ws://localhost/?token=",
			keepAlive: async () => undefined,
		}),
	}));
	vi.doMock("../agent/lib/hands", async (original) => ({
		...(await original<object>()),
		handsFor: () => ({ screen: { ensure }, browser: { activate, open } }),
	}));
	const { openBrowser, takeControl } = await import("../agent/lib/computer/http");
	const { addHandover, allocateScreen, HQ_SCREEN_USER, teamScreen } =
		await import("../agent/lib/computer/screens");
	const screen = await allocateScreen("default");
	await addHandover(screen.n, {
		reason: "Sign in to Notion",
		url: "https://notion.so/login",
		at: new Date().toISOString(),
		room: "desk",
		requestId: "request_1",
		jobId: null,
		targetId: "tab_1",
	});
	const post = (body: object) =>
		new Request("http://localhost/bot", { method: "POST", body: JSON.stringify(body) });
	const openForControl = () => openBrowser(post({ access: "control" }), access, HQ_SCREEN_USER);

	expect((await takeControl(post({}), access, HQ_SCREEN_USER)).status).toBe(200);
	expect(ensure).not.toHaveBeenCalled();

	const failed = await openForControl();
	expect(failed.status).toBe(502);
	expect(await failed.json()).toMatchObject({ error: "The browser did not start." });
	expect((await teamScreen("default"))?.browser.state).toBe("error");

	vi.useFakeTimers({ toFake: ["setTimeout"] });
	ensure.mockImplementationOnce(never);
	const slow = openForControl();
	await vi.waitFor(() => expect(ensure).toHaveBeenCalledTimes(2));
	await vi.advanceTimersByTimeAsync(20_000);
	vi.useRealTimers();
	expect(await (await slow).json()).toMatchObject({ mode: "starting" });

	ensure.mockResolvedValue({ started: true });
	expect(await (await openForControl()).json()).toMatchObject({ mode: "vnc", viewOnly: false });
	expect(activate).toHaveBeenCalledWith(screen.n, "tab_1");
	expect(open).toHaveBeenCalledWith(screen.n, "https://notion.so/login", { ifBlank: true });
	expect((await teamScreen("default"))?.browser.state).toBe("on");
}, 30_000);

it("saves the sign-ins on return only when no Bot is waiting to do it", async () => {
	const sync = vi.fn(async () => ({ synced: 0 }));
	const saveTabs = vi.fn(async () => ({ saved: 1 }));
	vi.doMock("../agent/lib/computer/control", () => ({
		computerControl: () => ({
			availability: async () => ({ state: "running" }),
			io: async () => ({}),
		}),
	}));
	vi.doMock("../agent/lib/hands", async (original) => ({
		...(await original<object>()),
		handsFor: () => ({ identity: { sync }, browser: { saveTabs } }),
	}));
	const { releaseControl } = await import("../agent/lib/computer/http");
	const { addHandover, allocateScreen, HQ_SCREEN_USER, setControl } =
		await import("../agent/lib/computer/screens");
	const screen = await allocateScreen("default");
	const returnControl = async () => {
		await setControl(screen.n, {
			by: "operator",
			since: new Date().toISOString(),
			until: new Date(Date.now() + 60_000).toISOString(),
			requestId: null,
		});
		const work: Promise<unknown>[] = [];
		await releaseControl(access, HQ_SCREEN_USER, { handBack: true }, (task) => work.push(task));
		await Promise.all(work);
	};

	await returnControl();
	expect(sync).toHaveBeenCalledTimes(1);

	await addHandover(screen.n, {
		reason: "Sign in to Notion",
		url: null,
		at: new Date().toISOString(),
		room: "desk",
		requestId: "request_1",
		jobId: null,
	});
	await returnControl();
	expect(sync).toHaveBeenCalledTimes(1);
	expect(saveTabs).toHaveBeenCalledTimes(2);
}, 30_000);

it("lets the Bot carry on while its sign-ins are still being saved", async () => {
	let finishSaving = () => {};
	const sync = vi.fn(
		() =>
			new Promise<void>((resolve) => {
				finishSaving = resolve;
			}),
	);
	const checkpointComputer = vi.fn(async () => undefined);
	vi.doMock("../agent/lib/hands", () => ({
		toolHands: async () => ({ identity: { sync } }),
	}));
	vi.doMock("../agent/lib/computer-backup", () => ({ checkpointComputer }));
	vi.doMock("../agent/lib/run-guard", () => ({
		guardSideEffect: async () => ({ ok: true, job: null }),
	}));
	vi.doMock("../agent/lib/session", () => ({ operator: () => access }));
	vi.doMock("../agent/lib/computer/screens", async (original) => ({
		...(await original<object>()),
		sessionBinding: async () => ({ n: 1 }),
	}));
	vi.doMock("../agent/subagents/teammate/lib/browser", () => ({
		browser: async () => ({ ok: true, output: "Signed in" }),
	}));
	vi.doMock("../agent/subagents/teammate/lib/journal", () => ({
		forgetPage: () => undefined,
		journal: async () => undefined,
	}));
	const { default: tool } = await import("../agent/subagents/teammate/tools/request_takeover");
	const execute = tool.execute as (input: object, ctx: object) => Promise<unknown>;

	const result = await execute({ reason: "Sign in to Notion" }, { session: { id: "s1" } });

	expect(result).toMatchObject({ handedBack: true, page: "Signed in" });
	expect(sync).toHaveBeenCalledOnce();
	expect(checkpointComputer).not.toHaveBeenCalled();
	finishSaving();
	await vi.waitFor(() => expect(checkpointComputer).toHaveBeenCalledOnce());
}, 30_000);
