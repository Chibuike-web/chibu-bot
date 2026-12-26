import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Buttons in Telegram (Approve, a question's options) work only in the paired
 * chat. eve answers its own buttons before the channel's `onMessage` runs, so
 * these go through the channel's real route.
 */

const TOKEN = "123456789:AAH" + "x".repeat(32);

let calls: { method: string; body: Record<string, unknown> }[];

beforeEach(() => {
	vi.resetModules();
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	calls = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
			const method = String(url).split("/").at(-1)!;
			calls.push({ method, body: JSON.parse(String(init?.body ?? "{}")) });
			if (method === "getMe")
				return Response.json({
					ok: true,
					result: { id: 42, is_bot: true, first_name: "Desk", username: "desk_bot" },
				});
			return Response.json({ ok: true, result: true });
		}),
	);
});

afterEach(() => vi.unstubAllGlobals());

async function connected() {
	const telegram = await import("../agent/lib/telegram");
	const status = await telegram.connectTelegram({
		workspaceId: "default",
		token: TOKEN,
		by: "owner",
		origin: null,
	});
	await telegram.pairTelegramChat(status.pairLink!.split("start=")[1]!, { id: "7", name: "Sam" });
	return telegram;
}

async function pairAgain(chatId: string) {
	const telegram = await import("../agent/lib/telegram");
	const status = await telegram.repairTelegram();
	await telegram.pairTelegramChat(status!.pairLink!.split("start=")[1]!, {
		id: chatId,
		name: "Sam",
	});
}

interface Identity {
	readonly authenticator: string;
	readonly issuer?: string;
	readonly principalId: string;
	readonly principalType: string;
}

/** Hands the channel an update as Telegram reports it; returns what reached a session, and as whom. */
async function receive(update: object, secret?: string) {
	const { default: channel } = await import("../agent/channels/telegram");
	const { readTelegramLink } = await import("../agent/lib/telegram");
	const { routes } = channel as unknown as {
		routes: { handler: (request: Request, context: unknown) => Promise<Response> }[];
	};
	const answers: unknown[] = [];
	const identities: Identity[] = [];
	const work: Promise<unknown>[] = [];
	calls = [];
	const response = await routes[0]!.handler(
		new Request("http://agent/eve/v1/telegram", {
			method: "POST",
			headers: {
				"x-telegram-bot-api-secret-token": secret ?? (await readTelegramLink())!.secret,
			},
			body: JSON.stringify({ update_id: 1, ...update }),
		}),
		{
			from: () => ({
				send: async (_message: unknown, options: { auth: Identity }) => {
					identities.push(options.auth);
				},
				respond: async (given: unknown, options: { auth: Identity }) => {
					answers.push(given);
					identities.push(options.auth);
					return { outcome: "accepted" };
				},
			}),
			resolveSession: async () => undefined,
			waitUntil: (task: Promise<unknown>) => work.push(task),
		},
	);
	await Promise.all(work);
	return {
		status: response.status,
		answers,
		identities,
		said: calls.filter((call) => call.method === "answerCallbackQuery").map((call) => call.body),
	};
}

async function press(chatId: number | null, secret?: string) {
	const message = {
		message_id: 5,
		text: "Send the email?",
		chat: { id: chatId, type: "private" },
	};
	return receive(
		{
			callback_query: {
				id: "press_1",
				from: { id: chatId ?? 7, is_bot: false, first_name: "Sam" },
				data: "eve:0:0",
				...(chatId === null ? {} : { message }),
			},
		},
		secret,
	);
}

const REFUSED = {
	callback_query_id: "press_1",
	show_alert: true,
	text: expect.stringContaining("no longer paired"),
};

describe("a button pressed in Telegram", () => {
	it("works in the paired chat", async () => {
		await connected();
		const { status, answers, said } = await press(7);
		expect(status).toBe(200);
		expect(answers).toHaveLength(1);
		expect(said).toEqual([expect.objectContaining({ callback_query_id: "press_1" })]);
	});

	it("counts as the person who wrote the message, or eve refuses Approve and Deny", async () => {
		await connected();
		const written = await receive({
			message: {
				message_id: 4,
				date: 1,
				from: { id: 7, is_bot: false, first_name: "Sam" },
				chat: { id: 7, type: "private" },
				text: "Send the email",
			},
		});
		const pressed = await press(7);
		expect(pressed.identities).toHaveLength(1);
		const { authenticator, issuer, principalType, principalId } = pressed.identities[0]!;
		expect(written.identities).toEqual([
			expect.objectContaining({ authenticator, issuer, principalType, principalId }),
		]);
	});

	it("does nothing in the old chat once another is paired, and says why", async () => {
		await connected();
		await pairAgain("8");
		const old = await press(7);
		expect(old).toMatchObject({ status: 200, answers: [] });
		expect(old.said).toEqual([REFUSED]);
		expect((await press(8)).answers).toHaveLength(1);
	});

	it("does nothing while the console waits for a new chat to pair", async () => {
		const telegram = await connected();
		await telegram.repairTelegram();
		const { answers, said } = await press(7);
		expect(answers).toEqual([]);
		expect(said).toEqual([REFUSED]);
	});

	it("does nothing when Telegram doesn't say which chat it came from", async () => {
		await connected();
		expect((await press(null)).answers).toEqual([]);
	});

	it("is refused without this bot's secret, and after the bot is disconnected", async () => {
		const telegram = await connected();
		const secret = (await telegram.readTelegramLink())!.secret;
		expect(await press(7, "wrong")).toEqual({ status: 401, answers: [], identities: [], said: [] });
		await telegram.disconnectTelegram();
		expect(await press(7, secret)).toEqual({ status: 401, answers: [], identities: [], said: [] });
		expect(await press(7, "")).toEqual({ status: 401, answers: [], identities: [], said: [] });
	});
});
