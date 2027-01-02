import {
	telegramChannel,
	type TelegramChannelEvents,
	type TelegramHandle,
	type TelegramMessageBody,
} from "eve/channels/telegram";
import { APPROVE_OPTION_ID, interaction, type Interaction } from "eve/events";

import { requestFields } from "./request-fields";

type ShowRequests = NonNullable<TelegramChannelEvents["interaction.opened"]>;

interface Button {
	readonly text: string;
	readonly callback_data: string;
}

interface ButtonState {
	readonly hitlCallbacks?: Readonly<
		Record<string, { readonly interactionId: string; readonly optionId: string }>
	>;
	readonly hitlPrompts?: Readonly<Record<string, { text: string }>>;
}

// WARNING: eve does not export its own handler, or the type of its button state. An eve upgrade can
// change both; tests/telegram-approval.test.ts fails when it does.
const eve = telegramChannel() as unknown as {
	readonly adapter: {
		readonly "interaction.opened": (event: unknown, context: object) => Promise<void>;
	};
};

function wasCut(request: Interaction, text: string): boolean {
	const input = request.call?.input;
	if (input === undefined || input === null || typeof input !== "object") return true;
	const lines = Object.entries(input).map(
		([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`,
	);
	return !lines.every((line) => text.includes(line));
}

async function sendWhole(telegram: TelegramHandle, input: unknown): Promise<boolean> {
	if (input === undefined || input === null || typeof input !== "object") return false;
	const fields = requestFields(input).map(({ label, value, group }) =>
		group === undefined ? `${label}: ${value}` : `${group}, ${label}: ${value}`,
	);
	try {
		await telegram.post(["This is the whole request:", ...fields].join("\n\n"));
		return true;
	} catch {
		return false;
	}
}

export const showRequests: ShowRequests = async (event, ctx) => {
	const { telegram } = ctx.channel;
	const state = ctx.channel.state as ButtonState;
	const texts = new Map<string, string>();

	const post = async (message: string | TelegramMessageBody) => {
		if (typeof message === "string") return telegram.post(message);
		let keyboard = (message.reply_markup?.inline_keyboard ?? []) as Button[][];
		const asked = state.hitlCallbacks?.[keyboard[0]?.[0]?.callback_data ?? ""];
		const request = asked && interaction(ctx.view, asked.interactionId);
		if (request?.request.kind !== "approval" || !wasCut(request, message.text))
			return telegram.post(message);

		let note = "The whole request is in the messages above.";
		if (!(await sendWhole(telegram, request.call?.input))) {
			note =
				"The whole request could not be sent here, so it can't be approved. Deny it, then ask again.";
			keyboard = keyboard.map((row) =>
				row.filter(
					(button) => state.hitlCallbacks?.[button.callback_data]?.optionId !== APPROVE_OPTION_ID,
				),
			);
		}
		const text = `${request.request.prompt}\n\n${note}`;
		texts.set(request.interactionId, text);
		return telegram.post({ ...message, text, reply_markup: { inline_keyboard: keyboard } });
	};

	await eve.adapter["interaction.opened"](event, {
		...ctx.channel,
		session: ctx.session,
		telegram: { ...telegram, post },
	});

	// WARNING: eve edits the message back to the shortened text it kept, unless this replaces it.
	for (const [id, text] of texts) {
		const prompt = state.hitlPrompts?.[id];
		if (prompt !== undefined) prompt.text = text;
	}
};
