import type { ToolContext } from "eve/tools";
import { beforeEach, expect, it, vi } from "vitest";

import { buildBoard } from "../agent/lib/board";
import { hireBot } from "../agent/lib/bots";
import {
	allocateScreen,
	bindSession,
	botTab,
	setBotTab,
	addHandover,
	setTabSite,
} from "../agent/lib/computer/screens";
import { assignJob, patchJob } from "../agent/lib/jobs";
import { refreshScreen } from "../agent/subagents/teammate/lib/browser";

vi.mock("../agent/lib/hands", async (original) => ({
	...(await original<typeof import("../agent/lib/hands")>()),
	toolHands: async () => ({
		screen: {
			capture: async () => ({
				bytes: new Uint8Array([1]),
				mediaType: "image/jpeg",
				url: "https://www.yankeecandle.com/reset?token=secret",
				title: "Reset",
			}),
		},
	}),
}));

const WORKSPACE = "default";
const SESSION = "session-1";

beforeEach(() => {
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
});

async function botOnTab(status: "running" | "scheduled") {
	const bot = await hireBot({
		workspaceId: WORKSPACE,
		hiredBy: "operator",
		name: "Jude",
		role: "Researcher",
		persona: "Research first.",
	});
	const job = await assignJob({
		workspaceId: WORKSPACE,
		botId: bot.id,
		title: "Compare candle prices",
		brief: "Compare candle prices",
		room: "desk",
		requestedBy: "operator",
	});
	await patchJob(WORKSPACE, job.id, (current) => ({ ...current, status }));
	await setBotTab(WORKSPACE, bot.id, {
		targetId: "tab-1",
		sessionId: SESSION,
		at: new Date().toISOString(),
	});
	return { id: bot.id, jobId: job.id };
}

async function siteOf(botId: string) {
	const board = await buildBoard(WORKSPACE);
	return board.members.find((member) => member.id === botId)?.computer.site;
}

it("names the site a working Bot is on, without the rest of the address", async () => {
	const { id: botId } = await botOnTab("running");
	await bindSession({ workspaceId: WORKSPACE, sessionId: SESSION, botId, jobId: "job-1", n: 1 });
	const ctx = { session: { id: SESSION, auth: { current: null, initiator: null } } };
	await refreshScreen(ctx as unknown as ToolContext);
	expect(await siteOf(botId)).toBe("yankeecandle.com");
	expect(JSON.stringify(await botTab(WORKSPACE, botId))).not.toContain("secret");
});

it("names no site for a blank page or a Bot that is not working", async () => {
	const { id: working } = await botOnTab("running");
	await setTabSite(WORKSPACE, working, SESSION, "about:blank");
	expect(await siteOf(working)).toBeNull();

	const { id: idle } = await botOnTab("scheduled");
	await setTabSite(WORKSPACE, idle, SESSION, "https://example.com/");
	expect(await siteOf(idle)).toBeNull();
});

it("ignores a page from a run that no longer holds the tab", async () => {
	const { id: botId } = await botOnTab("running");
	await setTabSite(WORKSPACE, botId, "older-session", "https://example.com/");
	expect(await siteOf(botId)).toBeNull();
});

it("says what a waiting Bot needs without repeating that it needs you", async () => {
	const { id, jobId } = await botOnTab("running");
	const screen = await allocateScreen(WORKSPACE);
	await addHandover(screen.n, {
		reason: "Sign in to the shop",
		url: null,
		at: new Date().toISOString(),
		room: `bot-${id}`,
		requestId: "request-1",
		jobId,
		botId: id,
	});
	const board = await buildBoard(WORKSPACE);
	const member = board.members.find((entry) => entry.id === id);
	expect(member?.presence).toBe("waiting");
	expect(member?.action).toBe("Sign in to the shop");
});
