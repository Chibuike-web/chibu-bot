import { defineState } from "eve/context";
import { typeSafeAi } from "@ai-sdk/typesafe-ai";
import { experimental_decide as decide } from "ai";
import { jevEnabled, spent } from "./jev";

const ask = (capability: string) => ({
	type: "boolean" as const,
	instructions: `Select the capabilities required to answer the \`latest\` message. Use \`previous\` requests only to resolve references. A greeting alone needs none. Roster lookups alone need no saved preferences. Is this capability required: ${capability}?`,
	criteria: {
		true: "Required to answer the latest message.",
		false: "Not required to answer the latest message.",
	},
});
const questions = {
	roster: ask(
		"Look up, hire, change or retire the team's bots, including what a bot does and who is working",
	),
	jobs: ask("Check, schedule or cancel jobs or ongoing work"),
	communication: ask("Send a notification or contact a teammate"),
	recipes: ask("Manage reusable recipes"),
	profile: ask("Use or edit the user's saved personal facts or preferences, including their name"),
	team: ask("Use or edit saved team rules or conventions, excluding roster lookup"),
};
type Capabilities = Record<keyof typeof questions, boolean>;
const fallback: Capabilities = {
	roster: true,
	jobs: true,
	communication: true,
	recipes: true,
	profile: true,
	team: true,
};
const model = "jev-1.16.0";

export const turnCapabilities = defineState("hq.capabilities", () => fallback);

export async function classify(message: string, previous: string) {
	if (!message.trim() || !jevEnabled()) return { groups: fallback };
	try {
		const { answers, usage } = await decide({
			model: typeSafeAi.decisionModel(model),
			state: {
				previous: previous === message ? "" : previous.slice(-700),
				latest: message.slice(0, 3000),
			},
			questions,
			maxRetries: 1,
			abortSignal: AbortSignal.timeout(10000),
		});
		const groups: Capabilities = {
			roster: answers.roster.probability >= 0.5,
			jobs: answers.jobs.probability >= 0.5,
			communication: answers.communication.probability >= 0.5,
			recipes: answers.recipes.probability >= 0.5,
			profile: answers.profile.probability >= 0.5,
			team: answers.team.probability >= 0.5,
		};
		return { groups, usage: spent(usage, undefined, `typesafe-ai/${model}`) };
	} catch {
		return { groups: fallback };
	}
}
