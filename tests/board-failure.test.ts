import { afterEach, beforeEach, expect, it, vi } from "vitest";

const WORKSPACE = "default";
const RAW = "browserType.connectOverCDP: Timeout 30000ms exceeded";

beforeEach(() => {
	vi.resetModules();
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
	vi.useRealTimers();
});

async function memberAfter(text: string, data: Record<string, unknown>) {
	const { hireBot } = await import("../agent/lib/bots");
	const { record } = await import("../agent/lib/activity");
	const { buildBoard } = await import("../agent/lib/board");
	const bot = await hireBot({
		workspaceId: WORKSPACE,
		hiredBy: "operator",
		name: "Atlas",
		role: "Generalist",
		persona: "Research first.",
	});
	vi.setSystemTime(Date.now() + 1000);
	await record({ workspaceId: WORKSPACE, kind: "job.failed", botId: bot.id, text, data });
	const board = await buildBoard(WORKSPACE);
	return board.members.find((member) => member.id === bot.id);
}

it("names the failed job in the sidebar, without the raw error", async () => {
	const title = "Book the Lagos flight";
	const member = await memberAfter(`Could not finish "${title}": ${RAW}`, { title, error: RAW });
	expect(member?.preview?.text).toBe(`Couldn't finish "${title}"`);
	expect(member?.action).toBe(`Couldn't finish "${title}"`);
});

it("keeps the raw error out when the job's name was not recorded", async () => {
	const member = await memberAfter(`Could not finish it: ${RAW}`, {});
	expect(member?.preview?.text).toBe("Couldn't finish a job");
	expect(member?.action).toBe("Couldn't finish a job");
});

it("says a failed turn got no reply", async () => {
	const member = await memberAfter(`A turn failed (unknown): ${RAW}`, { turn: true });
	expect(member?.preview?.text).toBe("Couldn't reply");
});
