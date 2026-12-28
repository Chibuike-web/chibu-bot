import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";

import { CATALOG, catalogEntry } from "../lib/catalog";
import { listConnectors, needsConnect } from "../lib/connectors";
import { operator } from "../lib/session";

export default defineWorkflowTool({
	description: `Show the operator a card to connect one of these apps for the team: ${CATALOG.map((entry) => entry.label).join(", ")}. They sign in or add a token on the card, so never ask for a key, token or password in chat.`,
	inputSchema: z.object({
		app: z.enum(CATALOG.map((entry) => entry.id)),
		reason: z
			.string()
			.trim()
			.min(1)
			.max(220)
			.describe(
				'The first sentence on the card: what you will do once it is connected. "Connect Linear so I can check your open issues."',
			),
	}),
	label: { start: ({ app }) => `Connect ${catalogEntry(app)?.label}` },
	async execute({ app, reason }, ctx) {
		"use workflow";
		const { workspaceId } = operator(ctx);
		if (await isConnected(workspaceId, app)) return { connected: true };

		const label = catalogEntry(app)?.label;
		const answer = await ctx.ask({
			prompt: `${reason} Every Bot in this workspace can use ${label} once connected.`,
			allowFreeform: false,
			options: [
				{ id: "connected", label: `I’ve connected ${label}`, style: "primary" },
				{ id: "skip", label: "Not now" },
			],
		});
		if (answer.status !== "answered" || answer.optionId === "skip")
			return {
				connected: false,
				note: `They haven't connected ${label}. The card stays in the thread for later, so don't ask again or start the work that needs it.`,
			};
		if (await isConnected(workspaceId, app))
			return { connected: true, note: `Continue what they asked for, using ${label}.` };
		return { connected: false, note: `${label} isn't connected yet. Never say it is.` };
	},
});

async function isConnected(workspaceId: string, app: string): Promise<boolean> {
	"use step";
	const connectors = await listConnectors(workspaceId);
	return connectors.some(
		(connector) =>
			connector.catalog === app &&
			connector.enabled &&
			connector.check.ok &&
			!needsConnect(connector),
	);
}
