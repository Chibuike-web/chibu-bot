import { z } from "zod";

export const DRAFT_BOT = z.object({
	name: z
		.string()
		.trim()
		.min(1)
		.max(40)
		.describe("A short human first name nobody on the team has: Ava, Milo."),
	title: z.string().min(1).max(60).describe("Its job in one to three words: Inbox triage."),
	summary: z
		.string()
		.min(1)
		.max(140)
		.describe("What it will do for the operator: under twelve words, starting with a verb."),
	role: z.string().min(1).max(120).describe("One line: what this Bot is for."),
	persona: z
		.string()
		.min(20)
		.max(4_000)
		.describe(
			"Standing instructions: how it works, what it must never do, what good output looks like.",
		),
	skills: z.array(z.string().max(40)).max(12).optional(),
	details: z
		.array(
			z.object({
				label: z.string().min(1).max(10).describe("One word: Checks, Replies, Skips, Needs."),
				value: z.string().min(1).max(80).describe("Every day at 8:00 AM."),
			}),
		)
		.max(5)
		.default([])
		.describe(
			"What the operator chose or should know before saying yes. Only what is true: a schedule here is one you will set up with assign_job once the Bot has joined.",
		),
	connect: z
		.string()
		.max(20)
		.optional()
		.describe(
			"Set this whenever the job needs an app that isn't connected yet, such as email or Notion. It gives the operator a button to connect it.",
		),
});

export type DraftBot = z.infer<typeof DRAFT_BOT>;

export type Hire =
	| { readonly state: "picked" | "busy" | "done" }
	| { readonly state: "failed"; readonly reason: string };

export type OfferedBot = DraftBot & { readonly id: string; readonly hire: Hire };

export interface Offer {
	readonly message: string;
	readonly bots: readonly OfferedBot[];
}

export const NOT_JOINED = "Couldn't join just now. Nothing was lost.";

export const listed = (names: readonly string[]): string => new Intl.ListFormat("en").format(names);

export function offerText({ message, bots }: Offer): string {
	const described = bots.map((bot) =>
		[
			`${bot.name}, ${bot.title}`,
			bot.hire.state === "failed" ? bot.hire.reason : bot.summary,
			...bot.details.map((detail) => `${detail.label}: ${detail.value}`),
		].join("\n"),
	);
	return [message, ...described].join("\n\n");
}

const YES = new Set(["yes", "yeah", "yep", "yup", "ok", "okay", "sure", "hire", "ahead", "do"]);
const FILLER = new Set(["go", "them", "all", "please", "thanks"]);

/** Bots are created on this answer: anything more than a yes ("yes, but twice a day") has to be false. */
export function saysYes(reply: string, names: readonly string[]): boolean {
	if (reply.includes("?")) return false;
	const wordsOf = (text: string): readonly string[] =>
		text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
	// With several Bots on the card, a name or "her" means only that one, which is a change.
	let whom: readonly string[] = [];
	if (names.length === 1) whom = ["it", "him", "her", ...wordsOf(names[0] ?? "")];
	if (names.length === 2) whom = ["both"];
	const words = wordsOf(reply);
	return (
		words.some((word) => YES.has(word)) &&
		words.every((word) => YES.has(word) || FILLER.has(word) || whom.includes(word))
	);
}
