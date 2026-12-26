import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Bot, Job } from "../agent/lib/types";

/** The teammate's start hook makes a session the job's run before its first model call. */

const restore = vi.hoisted(() => vi.fn(async () => true));
vi.mock("../agent/lib/computer-backup", () => ({
	ensureComputerRestored: restore,
	checkpointComputer: vi.fn(async () => undefined),
}));
// Imported per call: a mock outlives vi.resetModules, the store behind it does not.
vi.mock("../agent/subagents/teammate/lib/browser", () => ({
	bindScreen: async (ctx: { session: { id: string } }, botId: string, jobId: string) => {
		const { bindSession } = await import("../agent/lib/computer/screens");
		return bindSession({ sessionId: ctx.session.id, workspaceId: WORKSPACE, botId, jobId, n: 1 });
	},
}));

const WORKSPACE = "wss";
const bot = { name: "Atlas", role: "Generalist", persona: "Careful.", playbook: [], skills: [] };

async function claimed() {
	const jobs = await import("../agent/lib/jobs");
	const { renderBrief } = await import("../agent/lib/brief");
	const job = await jobs.assignJob({
		workspaceId: WORKSPACE,
		botId: "bot_1",
		requestedBy: "operator",
		title: "Check the listings",
		brief: "Look for new listings.",
	});
	const claim = await jobs.claimJob(WORKSPACE, job.id, {
		token: "lease_A",
		forMs: 60_000,
		status: "running",
		kind: "run",
		countAttempt: true,
	});
	expect(claim.ok).toBe(true);
	return {
		jobs,
		job,
		brief: renderBrief(bot as unknown as Bot, job, { token: "lease_A" }),
		read: async () => (await jobs.getJob(WORKSPACE, job.id)) as Job,
	};
}

/** Starts a turn of session `sess_A` that opened with `text`, and answers the reason it was cancelled, if it was. */
async function startTurn(text: string): Promise<string | null> {
	const hook = (await import("../agent/subagents/teammate/hooks/start")).default as unknown as {
		events: { "turn.started": (event: unknown, ctx: unknown) => Promise<void> };
	};
	const cancel = vi.fn();
	await hook.events["turn.started"](
		{},
		{
			session: {
				id: "sess_A",
				auth: {
					current: {
						principalId: "runtime",
						principalType: "runtime",
						authenticator: "test",
						attributes: { workspaceId: WORKSPACE, room: "desk" },
					},
					initiator: null,
				},
			},
			turn: { id: "t", input: [{ kind: "text", text }] },
			occurrence: { idempotencyKey: "k", abortSignal: new AbortController().signal },
			getSandbox: async () => {
				throw new Error("no computer in this test");
			},
			cancel,
		},
	);
	return cancel.mock.calls[0]?.[0] ?? null;
}

describe("starting a run", () => {
	// The first import of the hook takes seconds on a busy computer, which would count against the first test.
	beforeAll(() => import("../agent/subagents/teammate/hooks/start"), 30_000);

	beforeEach(() => {
		vi.resetModules();
		vi.stubEnv("BOT_STORE", "memory");
		restore.mockClear();
		restore.mockResolvedValue(true);
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
	});

	it("makes the session the job's run, on its Bot's screen, without a tool call", async () => {
		const { job, brief, read } = await claimed();
		const { sessionBinding } = await import("../agent/lib/computer/screens");

		expect(await startTurn(`You are the subagent "teammate".\n\nCaller message:\n${brief}`)).toBe(
			null,
		);
		expect((await read()).lease?.session).toBe("sess_A");
		expect(await sessionBinding(WORKSPACE, "sess_A")).toMatchObject({
			jobId: job.id,
			botId: "bot_1",
		});
		expect(restore).toHaveBeenCalledOnce();
	});

	it("stops a run that another run replaced, and leaves the new one alone", async () => {
		const { jobs, job, brief, read } = await claimed();
		await jobs.patchJob(WORKSPACE, job.id, (current) => ({
			...current,
			lease: current.lease && { ...current.lease, token: "lease_B" },
		}));

		expect(await startTurn(brief)).toContain("no longer owns job");
		expect((await read()).lease).toMatchObject({ token: "lease_B" });
		expect((await read()).lease?.session).toBeUndefined();
		expect(restore).not.toHaveBeenCalled();
	});

	it("stops a run whose job was cancelled", async () => {
		const { jobs, job, brief } = await claimed();
		await jobs.patchJob(WORKSPACE, job.id, (current) => ({ ...current, status: "cancelled" }));

		expect(await startTurn(brief)).toContain("was cancelled");
		expect(restore).not.toHaveBeenCalled();
	});

	it("leaves a later turn, which carries no brief, alone", async () => {
		const { read } = await claimed();

		expect(await startTurn("Use the second option.")).toBe(null);
		expect((await read()).lease?.session).toBeUndefined();
	});

	it("fails the turn when the run cannot be started, so no Bot works uncounted", async () => {
		const { brief } = await claimed();
		restore.mockRejectedValue(new Error("the store is down"));

		await expect(startTurn(brief)).rejects.toThrow("the store is down");
	});
});
