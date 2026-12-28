import { isDeepStrictEqual } from "node:util";

import { defineTool } from "eve/tools";
import type { ApprovalStatus } from "eve/tools/approval";
import { z } from "zod";

import { operator } from "../../../lib/session";

import { carryOut, loadProposal, sameWords } from "../lib/gate";
import { toolReturned, UNTRUSTED_TOOLS } from "../lib/page-tools";
import { oncePageOpen } from "../lib/page-open";

/**
 * The only way a consequential browser action happens: a person approves it.
 *
 * `page_click`, `page_fill` with submit, `page_set`, `page_upload`,
 * `page_tool` and `page_pilot` never send, pay, publish or delete on their own. When the gate
 * in `lib/gate.ts` flags an action they stop and hand back a proposal; this
 * tool asks for it. The approval is eve's, required on every call, and it is
 * bound to that one stored proposal: the request shows the person the
 * proposal's own description, and a call whose description does not match
 * the stored one, names a proposal from another session, or names one already
 * used is denied before anyone is asked.
 *
 * After approval the proposal is used once, the run is checked against its job
 * (a cancelled or superseded run does nothing), and the page and element are
 * read again: if they no longer match what was approved, nothing happens and
 * the Bot proposes again.
 */
const inputSchema = z.object({
	proposal: z.string().min(3).max(80).describe("The proposal id a browser tool returned."),
	action: z
		.string()
		.min(3)
		.max(1_000)
		.describe("The proposal's action text, exactly as the browser tool returned it."),
	flagged: z
		.array(z.string().max(400))
		.max(10)
		.describe("The proposal's flagged list, exactly as the browser tool returned it."),
	site: z
		.string()
		.max(300)
		.optional()
		.describe("The proposal's site, exactly as returned. Leave out when the proposal has none."),
	params: z
		.record(z.string(), z.unknown())
		.optional()
		.describe(
			"The proposal's params, whole and exactly as page_tool returned them. Leave out when the proposal has none.",
		),
});

type Input = z.infer<typeof inputSchema>;

export const tool = defineTool({
	description:
		"Ask a person to approve one browser action that another browser tool stopped at because it could send, spend, publish, delete or commit something, or is on a site they have not let Bots work on, and carry it out if they do. Pass every field of the proposal exactly as returned. Only use it when the brief calls for that action. If the page changed since, nothing happens and you are asked to propose it again.",
	inputSchema,
	approval: async ({ session, toolInput }): Promise<ApprovalStatus> => {
		const input = toolInput as Partial<Input> | undefined;
		if (
			typeof input?.proposal !== "string" ||
			typeof input.action !== "string" ||
			!Array.isArray(input.flagged)
		) {
			return {
				type: "denied",
				reason:
					"Pass the proposal's id, action and flagged exactly as the browser tool returned them.",
			};
		}
		const proposal = await loadProposal(
			operator({ session }).workspaceId,
			session.id,
			input.proposal,
		);
		if (proposal === null) {
			return {
				type: "denied",
				reason:
					"There is no such pending browser action for this run. Propose it again with the tool that made it.",
			};
		}
		if (proposal.usedAt !== undefined) {
			return {
				type: "denied",
				reason: "That proposal was already used. Propose the action again if it is still needed.",
			};
		}
		if (Date.parse(proposal.expiresAt) < Date.now()) {
			return {
				type: "denied",
				reason: "That proposal is too old. Read the page and propose the action again.",
			};
		}
		if (!sameWords(proposal.description, input.action)) {
			return {
				type: "denied",
				reason: `The action text must match the proposal exactly. It reads: ${proposal.description}`,
			};
		}
		const flagged = input.flagged;
		if (
			flagged.length !== proposal.reasons.length ||
			!proposal.reasons.every((reason, index) => sameWords(reason, flagged[index] ?? ""))
		) {
			return {
				type: "denied",
				reason: `The flagged list must match the proposal exactly. It reads: ${JSON.stringify(proposal.reasons)}`,
			};
		}
		// The person can let Bots work on the site named here, so it must be the page's own.
		if (input.site !== proposal.site) {
			return {
				type: "denied",
				reason:
					proposal.site === undefined
						? "This proposal has no site. Leave it out."
						: `The site must match the proposal exactly. It reads: ${proposal.site}`,
			};
		}
		if (!isDeepStrictEqual(input.params, proposal.tool?.params)) {
			return {
				type: "denied",
				reason:
					proposal.tool === undefined
						? "This proposal has no params. Leave them out."
						: `The params must match the proposal exactly. They read: ${JSON.stringify(proposal.tool.params)}`,
			};
		}
		// Never "approved": only a person approves.
		return "user-approval";
	},
	label: { start: ({ action }) => action },
	async execute({ proposal, action }, ctx) {
		const done = await carryOut(ctx, proposal, action);
		if (!done.ok) {
			return {
				done: false as const,
				proposal,
				reason: done.reason,
				error: done.message,
				...(done.drift === undefined ? {} : { changed: done.drift }),
			};
		}
		if (!done.result.ok) {
			return {
				done: false as const,
				proposal,
				reason: "failed",
				error: done.result.error,
				detail: done.result.detail,
			};
		}
		const { ok: _ok, returned, ...seen } = done.result;
		return {
			done: true as const,
			proposal,
			action: done.proposal.description,
			// A page tool's call answers with the tool's own result.
			...(done.proposal.kind === "tool"
				? { ...toolReturned(returned ?? null), untrusted: UNTRUSTED_TOOLS }
				: {}),
			...seen,
			verify:
				"Confirm on the page that it did what was intended, and keep a screenshot of the confirmation.",
		};
	},
});

export default oncePageOpen(tool);
