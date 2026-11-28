import { beforeEach, describe, expect, it, vi } from "vitest";

/** The Settings page's API: what the caller sees, and saves checked by the registry. */

vi.mock("../agent/lib/computer-backup", () => ({
	ensureComputerRestored: vi.fn(async () => undefined),
	checkpointComputer: vi.fn(async () => undefined),
}));
vi.mock("../agent/subagents/teammate/lib/browser", () => ({
	bindScreen: vi.fn(async () => undefined),
}));
vi.mock("../agent/lib/computer/shell", async (original) => ({
	...(await original<typeof import("../agent/lib/computer/shell")>()),
	stopRunCommands: vi.fn(async () => 0),
}));

type Route = {
	method: string;
	path: string;
	handler: (request: Request, args: unknown) => Promise<Response>;
};

beforeEach(() => {
	vi.resetModules();
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	vi.stubEnv("VERCEL", "");
	vi.stubEnv("NODE_ENV", "test");
});

async function call(method: "GET" | "PUT", body?: unknown) {
	const ops = (await import("../agent/channels/ops")).default as unknown as { routes: Route[] };
	const route = ops.routes.find(
		(candidate) => candidate.method === method && candidate.path === "/bot/v1/settings",
	)!;
	const response = await route.handler(
		new Request("http://localhost/bot/v1/settings", {
			method,
			headers: { "content-type": "application/json" },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		}),
		{ params: {} },
	);
	return { status: response.status, body: (await response.json()) as Record<string, any> };
}

describe("/bot/v1/settings", () => {
	it("gives the console every setting, as the owner", async () => {
		expect(await call("GET")).toMatchObject({ status: 200, body: { owner: true, editable: true } });
	});

	it("saves a change and refuses a malformed one", async () => {
		const saved = await call("PUT", { changes: { BOT_BROWSER_PAGE_CHARS: 9000 } });
		expect(saved.status).toBe(200);
		expect(
			saved.body.settings.find(
				(setting: { env: string }) => setting.env === "BOT_BROWSER_PAGE_CHARS",
			),
		).toMatchObject({ value: "9000", source: "setting" });
		expect((await call("PUT", { nope: 1 })).status).toBe(400);
	});
});
