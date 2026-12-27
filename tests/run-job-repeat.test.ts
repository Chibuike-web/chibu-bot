import { beforeEach, describe, expect, it, vi } from "vitest";

import { assignJob, claimJob, completeJob, failJob } from "../agent/lib/jobs";
import { hireBot } from "../agent/lib/bots";
import runJob from "../agent/tools/run_job";

const WORKSPACE = "default";

const session = {
	id: "sess",
	auth: {
		current: {
			principalId: "operator",
			principalType: "user",
			authenticator: "test",
			attributes: { workspaceId: WORKSPACE, room: "desk" },
		},
		initiator: null,
	},
	turn: { id: "t", sequence: 1 },
};

const mayRun = async (jobId: string) => {
	if (typeof runJob.approval !== "function") throw new Error("run_job has no approval policy");
	return runJob.approval({
		session,
		toolName: "run_job",
		toolInput: { jobId },
		callId: "call",
		abortSignal: new AbortController().signal,
	} as never);
};

const newJob = async () => {
	const bot = await hireBot({
		workspaceId: WORKSPACE,
		hiredBy: "operator",
		name: "Atlas",
		role: "Writer",
		persona: "Brief.",
	});
	return assignJob({
		workspaceId: WORKSPACE,
		botId: bot.id,
		requestedBy: "operator",
		room: "desk",
		title: "Notes",
		brief: "Write notes.",
	});
};

const start = (jobId: string) =>
	claimJob(WORKSPACE, jobId, { token: "run_A", forMs: 60_000, status: "running", kind: "run" });

describe("starting a job that needs no second start", () => {
	beforeEach(() => {
		vi.stubEnv("BOT_STORE", "memory");
	});

	it("lets a new job start", async () => {
		const job = await newJob();
		expect(await mayRun(job.id)).toBe("not-applicable");
	});

	it("turns down a job a bot is working on", async () => {
		const job = await newJob();
		await start(job.id);
		expect(await mayRun(job.id)).toMatchObject({ type: "denied" });
	});

	it("turns down a finished job", async () => {
		const job = await newJob();
		await start(job.id);
		await completeJob(
			WORKSPACE,
			job.id,
			{ summary: "Done.", deliverable: "Done.", openQuestions: [], needsHuman: false },
			{ token: "run_A" },
		);
		expect(await mayRun(job.id)).toMatchObject({ type: "denied" });
	});

	it("lets a failed job be tried again", async () => {
		const job = await newJob();
		await start(job.id);
		await failJob(WORKSPACE, job.id, "The connection was lost.", { token: "run_A" });
		expect(await mayRun(job.id)).toBe("not-applicable");
	});

	it("leaves an unknown job to the run, which says why", async () => {
		expect(await mayRun("job_nope")).toBe("not-applicable");
	});
});
