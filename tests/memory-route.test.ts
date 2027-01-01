import { beforeEach, describe, expect, it, vi } from "vitest";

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
	vi.stubEnv("BOT_CONSOLE_OPEN", "");
	vi.stubEnv("NODE_ENV", "test");
});

async function call(method: string, path: string, params: object = {}, body?: unknown) {
	const ops = (await import("../agent/channels/ops")).default as unknown as { routes: Route[] };
	const route = ops.routes.find(
		(candidate) => candidate.method === method && candidate.path === path,
	)!;
	const response = await route.handler(
		new Request("http://localhost/bot/v1", {
			method,
			headers: { "content-type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
		}),
		{ params, waitUntil: () => undefined },
	);
	return { status: response.status, body: (await response.json()) as Record<string, any> };
}

const ENTRY = "/bot/v1/memory/:slot/:id";
const LINES = "/bot/v1/bots/:botId/lines";

async function saveMemory(text: string) {
	const { body } = await call("POST", "/bot/v1/memory/:slot", { slot: "team" }, { text });
	return body.entry.id as string;
}

async function hireWren() {
	const { body } = await call(
		"POST",
		"/bot/v1/bots",
		{},
		{
			name: "Wren",
			role: "Sorts customer emails",
			persona: "- Warm and brief in every reply.\n- Drafts first, sends after approval.",
		},
	);
	return body.bot.id as string;
}

async function botInMemory(id: string) {
	const { body } = await call("GET", "/bot/v1/memory");
	return body.bots.find((bot: { id: string }) => bot.id === id);
}

describe("memory routes", () => {
	it("sets a memory aside and brings it back", async () => {
		const id = await saveMemory("Invoices need approval from Priya.");
		await call("PATCH", ENTRY, { slot: "team", id }, { setAside: true });
		const { body } = await call("GET", "/bot/v1/memory");
		const team = body.slots.find((slot: { slot: string }) => slot.slot === "team");
		const saved = team.entries[0];
		expect(saved.retired.source.who).toBe("you");

		await call("PATCH", ENTRY, { slot: "team", id }, { revive: true });
		const after = await call("GET", "/bot/v1/memory");
		const back = after.body.slots.find((slot: { slot: string }) => slot.slot === "team");
		expect(back.entries[0].retired).toBeNull();
	}, 120_000);

	it("refuses an edit made on old wording and says what it is now", async () => {
		const id = await saveMemory("Theo runs the website.");
		const edit = (text: string, previous: string) =>
			call("PATCH", ENTRY, { slot: "team", id }, { text, previous });
		expect((await edit("Theo runs the newsletter.", "Theo runs the website.")).status).toBe(200);
		const late = await edit("Theo runs the shop.", "Theo runs the website.");
		expect(late.status).toBe(409);
		expect(late.body.current).toBe("Theo runs the newsletter.");
	}, 120_000);
});

describe("PATCH /bot/v1/bots/:botId/lines", () => {
	it("adds, rewords and deletes a lesson, and puts it back in its place", async () => {
		const botId = await hireWren();
		const change = (body: object) => call("PATCH", LINES, { botId }, { list: "playbook", ...body });
		await change({ text: "Check the order number first." });
		await change({ text: "Copy Theo on refunds." });
		await change({ previous: "Copy Theo on refunds.", text: "Copy Maya on refunds." });
		await change({ previous: "Check the order number first." });
		expect((await botInMemory(botId)).playbook).toEqual(["Copy Maya on refunds."]);
		await change({ text: "Check the order number first.", at: 0 });
		expect((await botInMemory(botId)).playbook).toEqual([
			"Check the order number first.",
			"Copy Maya on refunds.",
		]);

		expect((await change({ text: "Copy Maya on refunds." })).body.error).toBe(
			"This is already saved.",
		);
		expect((await change({ previous: "Gone already.", text: "Something else now." })).status).toBe(
			409,
		);
		expect((await change({ text: "password: hunter2" })).status).toBe(400);
	}, 120_000);

	it("stops at forty lessons", async () => {
		const botId = await hireWren();
		for (let n = 1; n <= 40; n += 1)
			await call("PATCH", LINES, { botId }, { list: "playbook", text: `Lesson number ${n}.` });
		expect((await botInMemory(botId)).playbookFull).toBe(true);
		const extra = await call(
			"PATCH",
			LINES,
			{ botId },
			{ list: "playbook", text: "One more rule." },
		);
		expect(extra.body.error).toBe("Wren's playbook is full. Delete a lesson to add another.");
	}, 120_000);

	it("changes one instruction, and keeps the last one", async () => {
		const botId = await hireWren();
		const change = (body: object) =>
			call("PATCH", LINES, { botId }, { list: "instructions", ...body });
		await change({ previous: "- Warm and brief in every reply." });
		expect((await botInMemory(botId)).persona).toBe("- Drafts first, sends after approval.");
		const last = await change({ previous: "- Drafts first, sends after approval." });
		expect(last.body.error).toBe("A Bot needs at least one instruction.");
		expect((await botInMemory(botId)).persona).toBe("- Drafts first, sends after approval.");
	}, 120_000);
});

describe("recipes", () => {
	it("puts a deleted recipe back with how often it was used", async () => {
		const recipe = { name: "Weekly digest", when: "Fridays", brief: "Read the orders.", uses: 3 };
		const { body } = await call("POST", "/bot/v1/recipes", {}, recipe);
		await call("DELETE", "/bot/v1/recipes/:recipeId", { recipeId: body.recipe.id });
		await call("POST", "/bot/v1/recipes", {}, body.recipe);
		const list = await call("GET", "/bot/v1/recipes");
		expect(list.body.recipes).toMatchObject([recipe]);
	}, 120_000);
});
