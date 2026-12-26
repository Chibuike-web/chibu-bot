import { beforeEach, describe, expect, it, vi } from "vitest";

/** Pausing a Bot stops its work and keeps it for later; Stop in a thread leaves no job behind. */

const stopped = vi.hoisted(() => ({ calls: [] as string[][] }));
vi.mock("../agent/lib/computer/shell", async (original) => ({
	...(await original<typeof import("../agent/lib/computer/shell")>()),
	stopRunCommands: vi.fn(async (sessionIds: readonly string[]) => {
		stopped.calls.push([...sessionIds]);
		return 1;
	}),
}));

type Route = {
	method: string;
	path: string;
	handler: (request: Request, args: unknown) => Promise<Response>;
};

const WORKSPACE = "default";

beforeEach(() => {
	stopped.calls = [];
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	vi.stubEnv("VERCEL", "");
	vi.stubEnv("BOT_CONSOLE_OPEN", "");
	vi.stubEnv("NODE_ENV", "test");
});

async function setup() {
	const ops = (await import("../agent/channels/ops")).default as unknown as { routes: Route[] };
	const jobs = await import("../agent/lib/jobs");
	const { hireBot, patchBot } = await import("../agent/lib/bots");
	const { roomForBot } = await import("../agent/lib/rooms");
	const bot = await hireBot({
		workspaceId: WORKSPACE,
		hiredBy: "operator",
		name: "Atlas",
		role: "Generalist",
		persona: "Careful and brief.",
	});
	const room = roomForBot(bot.id);
	const log: string[] = [];
	let over = false;
	const call = async (method: string, path: string, params: object, body?: object) => {
		const route = ops.routes.find(
			(candidate) => candidate.method === method && candidate.path === path,
		)!;
		const response = await route.handler(
			new Request("http://localhost/", {
				method,
				headers: { "content-type": "application/json" },
				...(body === undefined ? {} : { body: JSON.stringify(body) }),
			}),
			{
				params,
				from: () => ({
					send: async (message: string) => {
						log.push(`send ${message}`);
						return { sessionId: "session" };
					},
					cancel: async () => {
						if (over) throw new Error("The session is no longer active.");
						log.push("cancel turn");
						return { status: "cancelled" };
					},
				}),
				attachSession: (id: string) => ({
					cancel: async () => void log.push(`cancel ${id}`),
					end: async () => void log.push(`end ${id}`),
				}),
				to: () => undefined,
				waitUntil: () => undefined,
			},
		);
		return { status: response.status, body: (await response.json()) as Record<string, unknown> };
	};
	const assign = (options: object = {}) =>
		jobs.assignJob({
			workspaceId: WORKSPACE,
			botId: bot.id,
			requestedBy: "operator",
			title: "Notes",
			brief: "Write notes.",
			room,
			...options,
		});
	const run = async (jobId: string, session = "sess_A") => {
		await jobs.claimJob(WORKSPACE, jobId, {
			token: "lease_A",
			forMs: 60_000,
			status: "running",
			kind: "run",
			countAttempt: true,
		});
		await jobs.patchJob(WORKSPACE, jobId, (current) => ({ ...current, sessionId: session }));
	};
	const read = async (jobId: string) => (await jobs.getJob(WORKSPACE, jobId))!;
	return {
		jobs,
		bot,
		log,
		assign,
		run,
		read,
		setStatus: (status: "active" | "paused") =>
			call("PATCH", "/bot/v1/bots/:botId", { botId: bot.id }, { status }),
		markPaused: () =>
			patchBot(WORKSPACE, bot.id, (current) => ({ ...current, status: "paused" as const })),
		say: () => call("POST", "/bot/v1/rooms/:room/messages", { room }, { message: "Write a haiku" }),
		endSession: () => {
			over = true;
		},
		stop: () => call("POST", "/bot/v1/rooms/:room/cancel", { room }),
	};
}

describe("pausing a Bot", () => {
	it("stops its running job, keeps it waiting, and starts it again on resume", async () => {
		const { log, assign, run, read, setStatus } = await setup();
		const job = await assign();
		await run(job.id);

		expect((await setStatus("paused")).status).toBe(200);
		expect(await read(job.id)).toMatchObject({ status: "queued", lease: null });
		expect(log).toEqual(["cancel sess_A", "end sess_A", "cancel turn"]);
		expect(stopped.calls).toEqual([["sess_A"]]);

		log.length = 0;
		await setStatus("active");
		expect(log).toHaveLength(1);
		expect(log[0]).toContain("Notes");
		expect((await read(job.id)).status).toBe("dispatched");
	}, 120_000);

	it("refuses anything the stopped run still tries to record", async () => {
		const { jobs, assign, run, read, setStatus } = await setup();
		const job = await assign();
		await run(job.id);
		await setStatus("paused");
		expect(await jobs.renewLease(WORKSPACE, job.id, "lease_A", 60_000)).toBe(false);
		expect((await read(job.id)).status).toBe("queued");
	}, 120_000);

	it("leaves a finished job waiting for its sign-off, and the turn that holds it", async () => {
		const { jobs, log, assign, read, setStatus } = await setup();
		const job = await assign();
		await jobs.patchJob(WORKSPACE, job.id, (current) => ({
			...current,
			status: "blocked",
			lease: {
				token: "lease_S",
				kind: "signoff",
				expiresAt: new Date(Date.now() + 60_000).toISOString(),
			} as never,
		}));
		await setStatus("paused");
		expect((await read(job.id)).status).toBe("blocked");
		expect(log).toEqual([]);
	}, 120_000);

	it("takes no message until it is resumed, and says so", async () => {
		const { log, say, setStatus } = await setup();
		await setStatus("paused");
		log.length = 0;
		expect(await say()).toMatchObject({
			status: 409,
			body: { error: "Atlas is paused. Resume Atlas, then send this again." },
		});
		expect(log).toEqual([]);
		await setStatus("active");
		expect((await say()).status).toBeLessThan(300);
	}, 120_000);

	it("does not look like it is thinking while a job waits", async () => {
		const { bot, assign, markPaused } = await setup();
		await assign();
		await markPaused();
		const { buildBoard } = await import("../agent/lib/board");
		const board = await buildBoard(WORKSPACE);
		expect(board.members.find((member) => member.id === bot.id)?.presence).toBe("idle");
	}, 120_000);
});

describe("Stop in a thread", () => {
	it("cancels a job that was about to start, and nothing planned for later", async () => {
		const { log, assign, read, stop } = await setup();
		const starting = await assign();
		const later = await assign({ runAt: new Date(Date.now() + 3_600_000).toISOString() });
		const routine = await assign({ everyMinutes: 60 });
		const elsewhere = await assign({ room: "desk" });

		expect((await stop()).body).toEqual({ status: "cancelled" });
		expect(log).toEqual(["cancel turn"]);
		expect((await read(starting.id)).status).toBe("cancelled");
		for (const job of [later, routine, elsewhere])
			expect((await read(job.id)).status).not.toBe("cancelled");
	}, 120_000);

	it("cancels the job even when the thread's turn is already over", async () => {
		const { assign, endSession, read, stop } = await setup();
		const job = await assign();
		endSession();
		await expect(stop()).rejects.toThrow();
		expect((await read(job.id)).status).toBe("cancelled");
	}, 120_000);

	it("leaves a paused Bot's job waiting for it", async () => {
		const { assign, markPaused, read, stop } = await setup();
		const job = await assign();
		await markPaused();
		await stop();
		expect((await read(job.id)).status).toBe("queued");
	}, 120_000);
});
