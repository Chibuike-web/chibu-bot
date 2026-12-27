import { beforeEach, describe, expect, it, vi } from "vitest";

/** A run's tab closes once its job is over, and only tabs runs recorded are ever closed. Its agent-browser session ends with it. */
describe("closeFinishedTabs", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.stubEnv("BOT_STORE", "memory");
	});

	it("closes the tabs of finished jobs, keeps open ones, and forgets only what closed", async () => {
		const { writeDoc } = await import("../agent/lib/store");
		const screens = await import("../agent/lib/computer/screens");
		const { closeFinishedTabs } = await import("../agent/lib/computer/tab-sweep");
		const job = (id: string, status: string) =>
			writeDoc(`jobs/ws/${id}.json`, { id, workspaceId: "ws", status });
		await job("job_done", "done");
		await job("job_open", "blocked");
		await job("job_cancelled", "cancelled");
		await job("job_stuck", "failed");
		const tab = (jobId: string) => ({
			n: 1,
			sessionId: `s_${jobId}`,
			jobId,
			at: "2026-10-15T10:00:00.000Z",
		});
		await screens.noteRunTab("ws", "t_done", tab("job_done"));
		await screens.noteRunTab("ws", "t_open", tab("job_open"));
		await screens.noteRunTab("ws", "t_cancelled", tab("job_cancelled"));
		await screens.noteRunTab("ws", "t_kept", tab("job_done"));
		await screens.noteRunTab("ws", "t_stuck", tab("job_stuck"));

		const close = vi.fn(async (_n: number, targetId: string) => ({ ok: targetId !== "t_stuck" }));
		const endRun = vi.fn(async (_session: string) => ({ ok: true, ended: true }));
		const closed = await closeFinishedTabs("ws", { browser: { close, endRun } } as never, "t_kept");

		expect(closed).toBe(2);
		// The sessions of the tabs that closed: their background processes, and any recording, end too.
		expect(endRun.mock.calls.map(([session]) => session).sort()).toEqual([
			"run-s_job_cancelled",
			"run-s_job_done",
		]);
		expect(close.mock.calls.map(([, targetId]) => targetId).sort()).toEqual([
			"t_cancelled",
			"t_done",
			"t_stuck",
		]);
		expect(Object.keys(await screens.readRunTabs("ws")).sort()).toEqual([
			"t_kept",
			"t_open",
			"t_stuck",
		]);
	});

	it("keeps a chat's tab while a Bot's run sweeps, until it sits unused with nobody asked to take it over", async () => {
		const screens = await import("../agent/lib/computer/screens");
		const { closeFinishedTabs } = await import("../agent/lib/computer/tab-sweep");
		const tab = (sessionId: string, hoursAgo: number) => ({
			n: 1,
			sessionId,
			jobId: null,
			at: new Date(Date.now() - hoursAgo * 60 * 60_000).toISOString(),
		});
		const { n } = await screens.allocateScreen("ws", "hq");
		await screens.noteRunTab("ws", "t_now", tab("sess_hq", 1));
		await screens.noteRunTab("ws", "t_idle", tab("sess_old", 7));
		await screens.noteRunTab("ws", "t_asking", tab("sess_asking", 7));
		await screens.addHandover(n, {
			reason: "Sign in to Gmail.",
			url: null,
			at: new Date().toISOString(),
			room: "desk",
			requestId: "ask_1",
			jobId: null,
			botId: "hq",
			targetId: "t_asking",
		});
		const close = vi.fn(async (_n: number, _targetId: string) => ({ ok: true }));
		const endRun = vi.fn(async () => ({ ok: true, ended: true }));
		const sweep = () => closeFinishedTabs("ws", { browser: { close, endRun } } as never, "t_bot");

		expect(await sweep()).toBe(1);
		expect(close.mock.calls.map(([, targetId]) => targetId)).toEqual(["t_idle"]);
		await screens.endHandovers("ws", () => true);
		expect(await sweep()).toBe(1);
		expect(Object.keys(await screens.readRunTabs("ws"))).toEqual(["t_now"]);
	});

	it("as a job ends, never wakes a computer that is not running", async () => {
		const io = vi.fn(async () => null);
		vi.doMock("../agent/lib/computer/control", () => ({
			computerControl: () => ({ availability: async () => ({ state: "stopped" }), io }),
		}));
		const { sweepFinishedTabs } = await import("../agent/lib/computer/tab-sweep");
		expect(await sweepFinishedTabs("ws")).toBe(0);
		expect(io).not.toHaveBeenCalled();
		vi.doUnmock("../agent/lib/computer/control");
	});
});
