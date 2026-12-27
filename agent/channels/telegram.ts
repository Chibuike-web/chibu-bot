import { defaultTelegramAuth, telegramChannel, type TelegramContext } from "eve/channels/telegram";

import { roomAttributes, TELEGRAM_ROOM } from "../lib/rooms";
import { noteAsked } from "../lib/roomstate";
import { showRequests } from "../lib/telegram-approval";
import {
	hasSecret,
	pairTelegramChat,
	readTelegramLink,
	telegramApi,
	telegramToken,
} from "../lib/telegram";

/**
 * HQ on Telegram (see `docs/plan/telegram.md`). The bot is connected from the
 * console, which keeps its token and webhook secret in the store, so both are
 * read per update and a new token needs no rebuild. Only the paired private
 * chat reaches HQ; it pairs by opening the console's link (`/start <code>`).
 * On a laptop the poller (`lib/telegram-poll.ts`) posts updates here with the
 * same secret, so both paths are one.
 */

const STRANGER =
	"This is a private assistant. Its owner pairs a chat from the console: Settings → Telegram.";

const UNPAIRED =
	"This chat is no longer paired, so the button did nothing. Use the paired chat or the console.";

interface ButtonPress {
	readonly id: string;
	readonly message?: { readonly chat: { readonly id: number } };
}

const nameOf = (
	from:
		| { readonly firstName?: string; readonly lastName?: string; readonly username?: string }
		| undefined,
): string =>
	[from?.firstName, from?.lastName].filter(Boolean).join(" ") ||
	(from?.username === undefined ? "Telegram" : `@${from.username}`);

const say = (ctx: TelegramContext, text: string) => ctx.telegram.post(text).catch(() => undefined);

export default telegramChannel({
	credentials: {
		botToken: async () => (await telegramToken()) ?? "",
		// Buttons must be checked here: eve acts on its own (Approve, a question's options) without calling `onMessage`.
		async webhookVerifier(request, body) {
			const link = await readTelegramLink();
			if (link === null || !hasSecret(link, request.headers.get("x-telegram-bot-api-secret-token")))
				return false;
			const update = JSON.parse(body) as { readonly callback_query?: ButtonPress };
			const press = update.callback_query;
			if (press === undefined || String(press.message?.chat.id) === link.chat?.id) return true;

			await telegramApi((await telegramToken(link)) ?? "", "answerCallbackQuery", {
				callback_query_id: press.id,
				text: UNPAIRED,
				show_alert: true,
			}).catch(() => undefined);
			// An empty update: Telegram gets its 200 and does not send the press again.
			return "{}";
		},
	},
	events: { "interaction.opened": showRequests },
	uploadPolicy: {
		allowedMediaTypes: ["image/*", "application/pdf", "text/*"],
		maxBytes: 10 * 1024 * 1024,
	},
	async onMessage(ctx, message) {
		const link = await readTelegramLink();
		const auth = defaultTelegramAuth(message);
		if (
			link === null ||
			message.chat.type !== "private" ||
			message.from === undefined ||
			message.from.isBot ||
			auth === null
		)
			return null;
		const text = (message.text || message.caption).trim();
		const start = /^\/start(?:@\w+)?(?:\s+(\S+))?$/.exec(text);

		if (link.chat === null) {
			const paired =
				start?.[1] === undefined
					? null
					: await pairTelegramChat(start[1], { id: message.chat.id, name: nameOf(message.from) });
			await say(
				ctx,
				paired === null
					? STRANGER
					: `Paired. This chat now talks to HQ, your chief of staff. Ask for anything, or "what is the team doing?"`,
			);
			return null;
		}
		if (link.chat.id !== message.chat.id) {
			await say(ctx, STRANGER);
			return null;
		}
		if (start !== null) {
			await say(ctx, `You're talking to HQ. Ask for anything, or "what is the team doing?"`);
			return null;
		}

		await ctx.telegram.startTyping();
		// What the person said, so "ask Atlas to…" hands the work to Atlas (see `lib/routing.ts`), as in the console.
		if (text !== "")
			await noteAsked(link.workspaceId, TELEGRAM_ROOM, text, new Date().toISOString()).catch(
				() => undefined,
			);
		return {
			// Must stay eve's own identity: eve signs button presses with it, and refuses Approve and Deny from anyone else.
			auth: {
				...auth,
				attributes: {
					...roomAttributes(link.workspaceId, TELEGRAM_ROOM),
					name: nameOf(message.from),
				},
			},
			title: "Telegram",
		};
	},
});
