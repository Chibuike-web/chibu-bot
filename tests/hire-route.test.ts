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

async function post(path: string, params: object, body: unknown) {
	const ops = (await import("../agent/channels/ops")).default as unknown as { routes: Route[] };
	const route = ops.routes.find(
		(candidate) => candidate.method === "POST" && candidate.path === path,
	)!;
	const response = await route.handler(
		new Request("http://localhost/bot/v1/bots", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		}),
		{ params, waitUntil: () => undefined },
	);
	return { status: response.status, body: (await response.json()) as Record<string, any> };
}

const hire = (body: unknown) => post("/bot/v1/bots", {}, body);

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

describe("POST /bot/v1/bots/:botId/duplicate", () => {
	it.each([4, 33, 34, 35, 39, 40])(
		"numbers every copy of a Bot with a %i-character name",
		async (length) => {
			const name = "W".repeat(length);
			await hire({ ...WREN, name });
			const copies: string[] = [];
			for (let n = 1; n <= 11; n += 1) {
				const { body } = await post("/bot/v1/bots/:botId/duplicate", { botId: WREN.id }, undefined);
				copies.push(body.bot.name);
			}
			expect(copies[0]).toBe(`${name.slice(0, 35)} copy`);
			expect(copies[1]).toBe(`${name.slice(0, 33)} copy 2`);
			expect(copies[10]).toBe(`${name.slice(0, 32)} copy 11`);
		},
		120_000,
	);
});
