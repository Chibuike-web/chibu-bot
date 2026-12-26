import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * An approval in Telegram shows everything it is for before it offers Approve.
 * These go through the channel and eve's own handler, inside a session built
 * with eve's code, because `lib/telegram-approval.ts` relies on both.
 */

const TOKEN = "123456789:AAH" + "x".repeat(32);
const AT = "2026-12-26T10:00:00.000Z";

interface Sent {
	readonly text: string;
	readonly reply_markup?: {
		readonly inline_keyboard: readonly (readonly { text: string; callback_data: string }[])[];
	};
}

interface Approval {
	readonly id: string;
	readonly input: Record<string, unknown> | undefined;
	readonly prompt?: string;
}

type Handler = (event: unknown, context: unknown) => Promise<void>;

let sent: Sent[];
let edited: { text: string }[];
/** Which `sendMessage` calls Telegram refuses, counted from 1. */
let refused: number[];

beforeEach(() => {
	vi.resetModules();
	vi.unstubAllEnvs();
	vi.stubEnv("BOT_STORE", "memory");
	vi.stubEnv("BOT_COMPUTER_KEY", "k".repeat(40));
	sent = [];
	edited = [];
	refused = [];
	let tries = 0;
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
			const method = String(url).split("/").at(-1);
			const body = JSON.parse(String(init?.body ?? "{}"));
			if (method === "getMe")
				return Response.json({
					ok: true,
					result: { id: 42, is_bot: true, first_name: "Desk", username: "desk_bot" },
				});
			if (method === "editMessageText") edited.push(body);
			if (method === "sendMessage") {
				tries += 1;
				if (refused.includes(tries))
					return Response.json({ ok: false, description: "Too Many Requests" }, { status: 429 });
				sent.push(body);
				return Response.json({
					ok: true,
					result: { message_id: sent.length, chat: { id: 7, type: "private" } },
				});
			}
			return Response.json({ ok: true, result: true });
		}),
	);
});

afterEach(() => vi.unstubAllGlobals());

const internal = (path: string) =>
	import(/* @vite-ignore */ `../node_modules/eve/dist/src/${path}`);

/** A chat whose session asks for these approvals, all in one step. */
async function ask(...approvals: Approval[]) {
	const telegram = await import("../agent/lib/telegram");
	const status = await telegram.connectTelegram({
		workspaceId: "default",
		token: TOKEN,
		by: "owner",
		origin: null,
	});
	await telegram.pairTelegramChat(status.pairLink!.split("start=")[1]!, { id: "7", name: "Sam" });

	const [{ ContextContainer, contextStorage }, { SessionKey }, current, fold] = await Promise.all([
		internal("context/container.js"),
		internal("context/keys.js"),
		internal("harness/session-machine/current.js"),
		internal("protocol/session-projection/fold.js"),
	]);
	const { default: channel } = await import("../agent/channels/telegram");
	const { adapter } = channel as unknown as {
		adapter: Record<"interaction.opened" | "interaction.settled", Handler> & {
			state: object;
			createAdapterContext: (base: object) => object;
		};
	};

	const view = fold.emptySessionView();
	const scope = { turnId: "t1" };
	let line = 0;
	/** Adds one committed line, as eve does, and returns its events. */
	const commit = (...facts: { type: string; data: unknown }[]) => {
		const events = facts.map((fact) => ({ ...fact, scope }));
		fold.foldLine(view, { at: AT, facts: events }, line);
		line += 1;
		return events;
	};
	commit({ type: "session.started", data: { runtime: {} } });
	commit({ type: "turn.started", data: { turnId: "t1", cause: {}, follows: null } });
	const opened = commit(
		...approvals.map(({ id, input, prompt }) => ({
			type: "interaction.opened",
			data: {
				interactionId: id,
				subject: { turnId: "t1" },
				request: {
					kind: "approval",
					prompt: prompt ?? "Approve Send payment on pay.example.com?",
					options: [
						{ id: "approve", label: "Approve" },
						{ id: "deny", label: "Deny" },
					],
				},
				origin: {
					sessionId: "bot",
					interactionId: `bot-${id}`,
					call: { callId: `call-${id}`, name: "page_confirm", input },
				},
			},
		})),
	);

	const container = new ContextContainer();
	container.set(SessionKey, {
		sessionId: "s1",
		auth: { current: null, initiator: null },
		turn: { id: "t1", sequence: 0 },
	});
	current.enterSessionProjectionAt(container, { view, counters: {} });
	const context = {
		...adapter.createAdapterContext({
			state: { ...adapter.state, chatId: "7", chatType: "private" },
			session: {},
			ctx: container,
		}),
		view,
	};
	const run = (task: () => Promise<void>) => contextStorage.run(container, task) as Promise<void>;
	await run(async () => {
		for (const event of opened) await adapter["interaction.opened"](event, context);
	});
	return {
		settle: async (id: string, optionId: string) => {
			const [event] = commit({
				type: "interaction.settled",
				data: { interactionId: id, outcome: "accepted", response: { optionId } },
			});
			await run(() => adapter["interaction.settled"](event, context));
		},
	};
}

const buttons = (message: Sent | undefined) =>
	(message?.reply_markup?.inline_keyboard ?? []).flat().map((button) => button.text);

const payment = (memo: string) => ({
	action: "Send payment on pay.example.com",
	flagged: ["the page's tool is called send_payment"],
	params: { memo, recipient: { account: "ACCT-1" }, amount: 4850 },
});

describe("an approval in Telegram", () => {
	it("stays one message when all of it fits", async () => {
		await ask({ id: "a", input: payment("Retainer") });
		expect(sent).toHaveLength(1);
		expect(sent[0]!.text).toContain("ACCT-1");
		expect(buttons(sent[0])).toEqual(["Approve", "Deny"]);
	});

	it("is sent whole first when it is too long, then asks", async () => {
		const memo = Array.from({ length: 1_500 }, (_, index) => `word${index}`).join(" ");
		await ask({ id: "a", input: payment(memo) });
		const whole = sent.slice(0, -1);
		expect(whole.length).toBeGreaterThan(1);
		const text = whole.map((message) => message.text).join(" ");
		expect(text).toContain("Params recipient account: ACCT-1");
		expect(text).toContain("Params amount: 4850");
		expect(memo.split(" ").filter((word) => !text.includes(word))).toEqual([]);
		expect(whole.flatMap(buttons)).toEqual([]);
		expect(sent.at(-1)!.text).toBe(
			"Approve Send payment on pay.example.com?\n\nThe whole request is in the messages above.",
		);
		expect(buttons(sent.at(-1))).toEqual(["Approve", "Deny"]);
	});

	it("is sent whole when it has more fields than eve lists", async () => {
		const input = Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`field_${n}`, `v${n}`]));
		await ask({ id: "a", input });
		expect(sent).toHaveLength(2);
		expect(sent[0]!.text).toContain("Field 11: v11");
		expect(buttons(sent[1])).toEqual(["Approve", "Deny"]);
	});

	it.each([1, 2])("offers only Deny when part %i does not arrive", async (part) => {
		refused = [part];
		await ask({ id: "a", input: payment("m".repeat(7_000)) });
		expect(sent.at(-1)!.text).toContain("it can't be approved");
		expect(buttons(sent.at(-1))).toEqual(["Deny"]);
	});

	it("offers only Deny when what it is for is not known", async () => {
		await ask({ id: "a", input: undefined });
		expect(sent).toHaveLength(1);
		expect(buttons(sent[0])).toEqual(["Deny"]);
	});

	it("keeps each request with its own buttons when several are asked at once", async () => {
		await ask(
			{ id: "a", input: payment("short"), prompt: "Approve first?" },
			{ id: "b", input: payment("m".repeat(7_000)), prompt: "Approve second?" },
		);
		const asked = sent.filter((message) => message.reply_markup !== undefined);
		expect(asked.map((message) => message.text.split("\n")[0])).toEqual([
			"Approve first?",
			"Approve second?",
		]);
		expect(asked[0]!.text).toContain("ACCT-1");
		expect(asked[1]!.text).toContain("in the messages above");
	});

	it("keeps the short question once it is answered", async () => {
		const chat = await ask({ id: "a", input: payment("m".repeat(7_000)) });
		await chat.settle("a", "approve");
		expect(edited).toHaveLength(1);
		expect(edited[0]!.text).toMatch(
			/^Approve Send payment on pay\.example\.com\?\n\nThe whole request is in the messages above\.\n\n.*Approve/,
		);
	});
});
