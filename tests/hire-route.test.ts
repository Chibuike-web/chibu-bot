import { beforeEach, describe, expect, it, vi } from "vitest";

type Route = {
	method: string;
	path: string;
	handler: (request: Request, args: unknown) => Promise<Response>;
};

const WREN = {
	id: "bot_abc234",
	name: "Wren",
	role: "Sorts customer emails",
	persona: "Warm and brief. Drafts every reply for approval.",
	template: "inbox",
};

beforeEach(() => {
	vi.resetModules();
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	vi.stubEnv("VERCEL", "");
	vi.stubEnv("BOT_CONSOLE_OPEN", "");
	vi.stubEnv("NODE_ENV", "test");
});

async function hire(body: unknown) {
	const ops = (await import("../agent/channels/ops")).default as unknown as { routes: Route[] };
	const route = ops.routes.find(
		(candidate) => candidate.method === "POST" && candidate.path === "/bot/v1/bots",
	)!;
	const response = await route.handler(
		new Request("http://localhost/bot/v1/bots", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		}),
		{ params: {}, waitUntil: () => undefined },
	);
	return { status: response.status, body: (await response.json()) as Record<string, any> };
}

describe("POST /bot/v1/bots", () => {
	it("keeps the id the console picked, so the face stays the same", async () => {
		const { status, body } = await hire(WREN);
		expect(status).toBe(201);
		expect(body.bot).toMatchObject({ id: "bot_abc234", name: "Wren" });
	}, 120_000);

	it("answers a request sent again with the same Bot", async () => {
		await hire(WREN);
		const again = await hire(WREN);
		expect(again.status).toBe(201);
		expect(again.body.bot.id).toBe("bot_abc234");
		const changed = await hire({ ...WREN, persona: "Formal, and copies me on every reply." });
		expect(changed.body.error).toBe("Wren is already on the team.");
	}, 120_000);

	it("refuses a taken name, a taken id, and ignores an id it did not make", async () => {
		await hire(WREN);
		expect((await hire({ ...WREN, id: "bot_xyz567" })).body.error).toBe(
			"Wren is already on the team.",
		);
		expect((await hire({ ...WREN, name: "Juno" })).status).toBe(409);
		const odd = await hire({ ...WREN, name: "Otto", id: "../secrets" });
		expect(odd.status).toBe(201);
		expect(odd.body.bot.id).toMatch(/^bot_[a-z2-9]{6}$/);
	}, 120_000);
});
