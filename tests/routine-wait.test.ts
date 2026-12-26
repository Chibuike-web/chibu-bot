import { expect, it, vi } from "vitest";

const sleeps: Date[] = [];
vi.mock("eve/workflow", async (original) => ({
	...(await original<object>()),
	sleep: async (until: Date | string) => {
		if (until instanceof Date) sleeps.push(until);
		else await new Promise(() => undefined);
	},
}));

it("waits for a routine's next cycle after one that failed", async () => {
	vi.stubEnv("BOT_STORE", "memory");
	const { hireBot } = await import("../agent/lib/bots");
	const { assignJob, getJob } = await import("../agent/lib/jobs");
	const { default: runJob } = await import("../agent/tools/run_job");
	const bot = await hireBot({
		workspaceId: "default",
		hiredBy: "operator",
		name: "Atlas",
		role: "Writer",
		persona: "Brief.",
	});
	const job = await assignJob({
		workspaceId: "default",
		botId: bot.id,
		requestedBy: "operator",
		room: "desk",
		title: "Check the disk",
		brief: "Run df -h.",
		everyMinutes: 30,
	});
	const replies: unknown[] = [];
	const receive = async () => ({
		input: { jobId: job.id, now: true },
		abortSignal: new AbortController().signal,
	});
	await runJob.serve(
		receive as never,
		{
			session: {
				id: "sess",
				auth: { current: null, initiator: null },
			},
			agent: () => ({ send: async () => Promise.reject(new Error("The connection was lost.")) }),
			reply: (reply: unknown) => replies.push(reply),
		} as never,
	);
	expect(replies).toEqual([expect.objectContaining({ status: "scheduled" })]);
	const next = (await getJob("default", job.id))!.runAt!;
	expect(sleeps[0]?.toISOString()).toBe(new Date(next).toISOString());
});
