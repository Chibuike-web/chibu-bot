import { defineState } from "eve/context";
import { typeSafeAi } from "@ai-sdk/typesafe-ai";
import { experimental_decide as decide } from "ai";
import { accountGateway } from "./accounts/gateway";
import { DEFAULT_MODEL, jevEnabled, spent } from "./jev";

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
	browser: ask("Open, read or act on a website or web app, including a webmail inbox"),
	email: ask("Send an email"),
	files: ask("Give the user a file to open or keep"),
};
type Capabilities = Record<keyof typeof questions, boolean>;
/** What HQ uses most is listed; `eve__search` finds the rest. */
const fallback: Capabilities = {
	roster: true,
	jobs: true,
	communication: false,
	recipes: false,
	profile: true,
	team: true,
	browser: false,
	email: false,
	files: false,
};
const model = "jev-1.16.0";

export const turnCapabilities = defineState("hq.capabilities", () => fallback);

export async function classify(workspaceId: string, message: string, previous: string) {
	if (!message.trim() || !jevEnabled()) return { groups: fallback };
	try {
		const ownGateway = await accountGateway(workspaceId);
		const { answers, usage } = await decide({
			model:
				ownGateway === null
					? typeSafeAi.decisionModel(model)
					: ownGateway.decisionModel(DEFAULT_MODEL),
			state: {
				previous: previous === message ? "" : previous.slice(-700),
				latest: message.slice(0, 3000),
			},
			questions,
			maxRetries: 1,
			abortSignal: AbortSignal.timeout(10000),
		});
		const browser = answers.browser.probability >= 0.5;
		const email = answers.email.probability >= 0.5;
		const groups: Capabilities = {
			// Work goes to the Bot that already does it, so HQ looks at the team first.
			roster: answers.roster.probability >= 0.5 || browser || email,
			jobs: answers.jobs.probability >= 0.5,
			communication: answers.communication.probability >= 0.5,
			recipes: answers.recipes.probability >= 0.5,
			profile: answers.profile.probability >= 0.5,
			team: answers.team.probability >= 0.5,
			browser,
			email,
			files: answers.files.probability >= 0.5,
		};
		return { groups, usage: spent(usage, undefined, `typesafe-ai/${model}`) };
	} catch {
		return { groups: fallback };
	}
}
