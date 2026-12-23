import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A routine whose run fails loses that cycle, not the routine: it is scheduled
 * for its next time with the error kept. A one-off job, or a failure that is
 * final (its Bot left the team), still ends in "failed".
 */

const WORKSPACE = "default";

beforeEach(() => {
	vi.resetModules();
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
});

async function claimed(everyMinutes: number | null) {
	const jobs = await import("../agent/lib/jobs");
	const job = await jobs.assignJob({
		workspaceId: WORKSPACE,
		botId: "bot_1",
		requestedBy: "operator",
		title: "Check the disk",
		brief: "Run df -h.",
		...(everyMinutes === null ? {} : { everyMinutes }),
	});
	expect(
		(
			await jobs.claimJob(WORKSPACE, job.id, {
				token: "lease_A",
				forMs: 60_000,
				status: "running",
				kind: "run",
				countAttempt: true,
			})
		).ok,
	).toBe(true);
	return { jobs, job };
}

describe("retrying a failed job", () => {
	it("queues it now and tells the feed, and only once", async () => {
		const { jobs, job } = await claimed(null);
		expect(await jobs.retryJob(WORKSPACE, job.id)).toBeNull();
		await jobs.failJob(WORKSPACE, job.id, "boom", { token: "lease_A" });
		expect(await jobs.retryJob(WORKSPACE, job.id)).toMatchObject({
			status: "queued",
			lease: null,
			error: null,
		});
		expect(await jobs.retryJob(WORKSPACE, job.id)).toBeNull();
		expect((await jobs.listOpenJobs(WORKSPACE)).map((open) => open.id)).toContain(job.id);
		const { recentActivity } = await import("../agent/lib/activity");
		const feed = await recentActivity(WORKSPACE, { limit: 10 });
		expect(feed.map((event) => event.text)).toContain('Trying "Check the disk" again.');
	});
});

describe("a failed run", () => {
	it("keeps a routine on its schedule, from now", async () => {
		const { jobs, job } = await claimed(30);
		const before = Date.now();
		const failed = await jobs.failJob(
			WORKSPACE,
			job.id,
			"Response stream ended without a finish reason.",
			{ token: "lease_A", routineGoesOn: true },
		);
		expect(failed).toMatchObject({
			status: "scheduled",
			error: "Response stream ended without a finish reason.",
			lease: null,
		});
		const next = Date.parse(failed!.runAt!);
		expect(next).toBeGreaterThanOrEqual(before + 29 * 60_000);
		expect(next).toBeLessThanOrEqual(Date.now() + 31 * 60_000);
	});

	it("still ends a one-off job, and a routine when the failure is final", async () => {
		const once = await claimed(null);
		expect(
			await once.jobs.failJob(WORKSPACE, once.job.id, "Broke", {
				token: "lease_A",
				routineGoesOn: true,
			}),
		).toMatchObject({ status: "failed" });
		const routine = await claimed(30);
		expect(
			await routine.jobs.failJob(WORKSPACE, routine.job.id, "Its bot is no longer on the roster.", {
				token: "lease_A",
			}),
		).toMatchObject({ status: "failed" });
	});
});

describe("changing a routine", () => {
	it("keeps its next run when only the name changes", async () => {
		const jobs = await import("../agent/lib/jobs");
		const job = await jobs.assignJob({
			workspaceId: WORKSPACE,
			botId: "bot_1",
			requestedBy: "operator",
			title: "Check the disk",
			brief: "Run df -h.",
			everyMinutes: 60,
			runAt: "2026-12-24T08:30:00.000Z",
		});
		const renamed = await jobs.rescheduleJob(WORKSPACE, job.id, {
			title: "Check disk space",
		});
		expect(renamed).toMatchObject({
			ok: true,
			job: { title: "Check disk space", runAt: job.runAt },
		});
		const slower = await jobs.rescheduleJob(WORKSPACE, job.id, { everyMinutes: 120 });
		expect(slower.ok && slower.job.runAt).not.toBe(job.runAt);
	});
});
