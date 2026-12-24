import { createHash } from "node:crypto";

import { defineDynamic, defineWorkflowTool } from "eve/tools";
import { z } from "zod";

import { findBot, getBot, hireBot, isReservedName, RESERVED_NAME_REFUSAL } from "../lib/bots";
import { within } from "../lib/cancel";
import { idFrom, newId } from "../lib/ids";
import { writeIntro } from "../lib/intro";
import {
	DRAFT_BOT,
	type DraftBot,
	type Hire,
	listed,
	NOT_JOINED,
	type OfferedBot,
	offerText,
	saysYes,
} from "../lib/offer";
import { operator } from "../lib/session";
import { turnCapabilities } from "../lib/turn-tools";

const namesOf = (bots: readonly OfferedBot[]) => bots.map((bot) => bot.name);

const tool = defineWorkflowTool({
	description:
		"Show the operator the new Bots you would hire, on a card with Hire and Not now. Nobody is created unless they say yes there, so never ask for a yes yourself first. Before calling it you must know, from the operator's own words, what the Bot should do. If it will send, post or change things for them, you must also know whether it does that on its own or shows them first. Ask with ask_question for whichever is missing: one short plain sentence as the prompt, and the choices only in options, never listed in the prompt too. In a Bot's own thread, that Bot is recorded as the creator.",
	inputSchema: z.object({
		message: z
			.string()
			.min(1)
			.max(300)
			.describe(
				'Your words above the card, the only ones the operator sees with it: "Here\'s Wren. Hire them as they are, or tell me what to change." After a change, say what changed.',
			),
		bots: z
			.array(DRAFT_BOT)
			.min(1)
			.max(5)
			.describe("One Bot, or a small team when the operator described several different jobs."),
	}),
	label: { start: ({ bots }) => `Hire ${listed(bots.map((bot) => bot.name))}` },
	async *execute(input, ctx) {
		"use workflow";
		const { workspaceId, id: hiredBy, botId: creatorId } = operator(ctx);
		const drafted = await draft(
			workspaceId,
			`${ctx.session.id}:${ctx.session.turn.id}`,
			input.bots,
		);
		if ("reason" in drafted) return { hired: [], note: drafted.reason };

		let { bots } = drafted;
		let { message } = input;
		const setHire = (id: string, hire: Hire) => {
			bots = bots.map((bot) => (bot.id === id ? { ...bot, hire } : bot));
		};

		for (;;) {
			yield { message, bots };
			const joined = bots.filter((bot) => bot.hire.state === "done");
			const waiting = bots.filter((bot) => bot.hire.state !== "done");
			const failed = waiting.some((bot) => bot.hire.state === "failed");
			const who = waiting.length === 1 ? listed(namesOf(waiting)) : `${waiting.length} Bots`;
			const answer = await ctx.ask({
				prompt: offerText({ message, bots }),
				allowFreeform: true,
				options: [
					{ id: "hire", label: failed ? `Try ${who} again` : `Hire ${who}`, style: "primary" },
					{ id: "skip", label: joined.length === 0 ? "Not now" : `Leave ${who} out` },
				],
			});

			if (answer.status !== "answered")
				return {
					hired: namesOf(joined),
					note: "The card closed without an answer, so nobody else was hired. Never say they were.",
				};
			if (answer.optionId === "skip")
				return {
					hired: namesOf(joined),
					declined: namesOf(waiting),
					note: "They chose not to hire the declined Bots. Say so in a few words and leave it there.",
				};
			if (answer.optionId === undefined && !saysYes(answer.text ?? "", namesOf(waiting)))
				return {
					hired: namesOf(joined),
					reply: answer.text,
					note: "Nobody else was hired. `reply` is what the operator typed instead of pressing Hire. If it changes something, call hire_bot again with every Bot still wanted and the change made. If it drops the idea, say you didn't create anything. Otherwise answer it, then show the card again.",
				};

			// The button sends the ids still ticked on the card.
			const ticked = answer.optionId === "hire" ? answer.text?.split(" ") : undefined;
			const chosen = waiting.filter((bot) => ticked === undefined || ticked.includes(bot.id));
			bots = [...joined, ...chosen];
			for (const bot of chosen) setHire(bot.id, { state: "busy" });
			yield { message, bots };
			for (const bot of chosen) {
				setHire(bot.id, await join(workspaceId, hiredBy, creatorId, bot));
				yield { message, bots };
			}

			const nowJoined = bots.filter((bot) => bot.hire.state === "done");
			const missing = bots.filter((bot) => bot.hire.state === "failed");
			await introduce(
				workspaceId,
				chosen.filter((bot) => nowJoined.some((done) => done.id === bot.id)).map((bot) => bot.id),
			);
			if (missing.length === 0)
				return {
					hired: namesOf(nowJoined),
					note: "They are on the team. Say that in a few words, then the next step, and nothing else. If the card showed a schedule, set it up now with assign_job and run_job, unless an app it needs isn't connected yet: then say what to connect first.",
				};
			message =
				nowJoined.length === 0
					? `${listed(namesOf(missing))} couldn't join just now. I kept everything you chose.`
					: `${listed(namesOf(nowJoined))} ${nowJoined.length === 1 ? "is" : "are"} on the team. ${listed(namesOf(missing))} couldn't join just now.`;
		}
	},
});

async function draft(
	workspaceId: string,
	turn: string,
	drafts: readonly DraftBot[],
): Promise<{ bots: OfferedBot[] } | { reason: string }> {
	"use step";
	const bots: OfferedBot[] = [];
	for (const bot of drafts) {
		if (isReservedName(bot.name)) return { reason: `${RESERVED_NAME_REFUSAL} Pick another name.` };
		const existing = await findBot(workspaceId, bot.name);
		if (existing !== null)
			return {
				reason: `${existing.name} is already on the team (${existing.id}, ${existing.role}). If the operator chose this name, ask what to call the new one and suggest a name. If you chose it, pick another.`,
			};
		if (bots.some((other) => other.name.toLowerCase() === bot.name.toLowerCase()))
			return { reason: `Two Bots can't both be called ${bot.name}.` };
		// Named by the turn, so a changed card keeps the Bot's face, and a Bot hired again after it was removed never gets its old thread.
		const id = idFrom(
			"bot",
			createHash("sha256").update(`${turn}:${bot.name.toLowerCase()}`).digest(),
		);
		const used = (await getBot(workspaceId, id)) !== null;
		bots.push({ ...bot, id: used ? newId("bot") : id, hire: { state: "picked" } });
	}
	return { bots };
}

async function join(
	workspaceId: string,
	hiredBy: string,
	creatorId: string | null,
	bot: OfferedBot,
): Promise<Hire> {
	"use step";
	try {
		// Saved before an earlier try was cut off: they are already in.
		if ((await getBot(workspaceId, bot.id)) !== null) return { state: "done" };
		// The card can wait for days, and the name may have been taken since.
		if ((await findBot(workspaceId, bot.name)) !== null)
			return { state: "failed", reason: `Someone called ${bot.name} joined in the meantime.` };
		const creator = creatorId === null ? null : await getBot(workspaceId, creatorId);
		await hireBot({
			id: bot.id,
			workspaceId,
			hiredBy,
			name: bot.name,
			role: bot.role,
			persona: bot.persona,
			...(bot.skills ? { skills: bot.skills } : {}),
			...(creator === null ? {} : { createdBy: { botId: creator.id, name: creator.name } }),
		});
		return { state: "done" };
	} catch (error) {
		console.warn(
			`[bot] could not hire ${bot.name}: ${error instanceof Error ? error.message : String(error)}`,
		);
		// hireBot can fail after the Bot is saved, and then they are in.
		if ((await getBot(workspaceId, bot.id)) !== null) return { state: "done" };
		return { state: "failed", reason: NOT_JOINED };
	}
}

async function introduce(workspaceId: string, ids: readonly string[]): Promise<void> {
	"use step";
	await Promise.all(
		ids.map(async (id) => {
			try {
				const bot = await getBot(workspaceId, id);
				if (bot !== null) await within(writeIntro(bot), 15_000);
			} catch (error) {
				console.warn(
					`[bot] no intro for ${id}: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}),
	);
}

export default defineDynamic(() =>
	turnCapabilities.get().roster ? tool : { ...tool, deferred: true },
);
