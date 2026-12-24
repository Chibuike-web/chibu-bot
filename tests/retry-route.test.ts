import { beforeEach, describe, expect, it, vi } from "vitest";

type Route = {
	method: string;
	path: string;
	handler: (request: Request, args: unknown) => Promise<Response>;
};

const WORKSPACE = "default";

beforeEach(() => {
	vi.resetModules();
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	vi.stubEnv("VERCEL", "");
	vi.stubEnv("BOT_CONSOLE_OPEN", "");
	vi.stubEnv("NODE_ENV", "test");
});

describe("POST /bot/v1/jobs/:jobId/retry", () => {
	it("sends the retried job as the person, and other due jobs as the app", async () => {
		const ops = (await import("../agent/channels/ops")).default as unknown as { routes: Route[] };
		const jobs = await import("../agent/lib/jobs");
		const { hireBot } = await import("../agent/lib/bots");
		const bot = await hireBot({
			workspaceId: WORKSPACE,
			hiredBy: "operator",
			name: "Atlas",
			role: "Generalist",
			persona: "Careful and brief.",
		});
		const assign = (title: string) =>
			jobs.assignJob({
				workspaceId: WORKSPACE,
				botId: bot.id,
				requestedBy: "operator",
				title,
				brief: "Look.",
			});
		const failed = await assign("Research design tools");
		await jobs.failJob(WORKSPACE, failed.id, "The internet connection was lost.");
		await assign("Watch the listings");

		const senders: Record<string, string> = {};
		const from = () => ({
			send: async (message: string, options: { auth: { principalType: string } }) => {
				const title = /"(.*)"/.exec(message)?.[1] ?? "";
				senders[title] = options.auth.principalType;
				return { sessionId: "session" };
			},
		});
		const route = ops.routes.find(
			(candidate) => candidate.method === "POST" && candidate.path === "/bot/v1/jobs/:jobId/retry",
		)!;
		const response = await route.handler(
			new Request(`http://localhost/bot/v1/jobs/${failed.id}/retry`, { method: "POST" }),
			{ params: { jobId: failed.id }, from, attachSession: () => undefined, to: () => undefined },
		);

		expect(response.status).toBe(200);
		expect(senders).toEqual({ "Research design tools": "user", "Watch the listings": "runtime" });
	}, 120_000);
});
