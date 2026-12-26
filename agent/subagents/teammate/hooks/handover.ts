import { call } from "eve/events";
import { defineHook } from "eve/hooks";

import { record } from "../../../lib/activity";
import {
	addHandover,
	endHandovers,
	isRequestOf,
	sessionBinding,
} from "../../../lib/computer/screens";
import { getJob } from "../../../lib/jobs";
import { roomForBot } from "../../../lib/rooms";
import { operator } from "../../../lib/session";

/**
 * A Bot at work, or HQ in its chat, asking a person to take over its browser.
 *
 * The request is an approval inside the session that asks, so each agent runs
 * this hook (HQ's is `agent/hooks/handover.ts`). The handover is recorded on
 * the team's screen, where the console's roster, banner, and computer view read
 * it. It clears when the request resolves, or when the work resumes
 * (`request_takeover`). Bookkeeping must never take down the turn, so failures
 * are swallowed.
 */
const TAKEOVER_TOOL = /(^|__)request_takeover$/;

export default defineHook({
	events: {
		async "interaction.opened"(event, ctx) {
			// One approval per call: the call says which tool asks, and with what.
			const { interactionId, request, subject } = event.data;
			if (request.kind !== "approval" || !("callId" in subject)) return;
			const asking = call(ctx.view, subject.callId);
			if (asking === undefined || !TAKEOVER_TOOL.test(asking.name)) return;
			try {
				const { workspaceId, room } = operator(ctx);
				const binding = await sessionBinding(workspaceId, ctx.session.id);
				if (binding === null) return;
				const job = binding.jobId === null ? null : await getJob(workspaceId, binding.jobId);
				const input = (
					asking.input !== null && typeof asking.input === "object" && !Array.isArray(asking.input)
						? asking.input
						: {}
				) as Record<string, unknown>;
				const reason =
					typeof input.reason === "string"
						? input.reason.slice(0, 300)
						: "Needs you to take over its browser";
				await addHandover(binding.n, {
					reason,
					url: typeof input.url === "string" ? input.url.slice(0, 500) : null,
					at: new Date().toISOString(),
					room: binding.jobId === null ? room : (job?.room ?? roomForBot(binding.botId)),
					requestId: interactionId,
					jobId: binding.jobId,
					botId: binding.botId,
					sessionId: ctx.session.id,
					targetId: binding.targetId,
				});
				await record({
					workspaceId,
					kind: "input.requested",
					botId: binding.botId,
					jobId: binding.jobId,
					text: `Needs you to take over its browser: ${reason}`,
					data: { requestIds: [interactionId], takeover: true },
				});
			} catch {
				// The card in the thread still asks.
			}
		},

		async "interaction.settled"(event, ctx) {
			try {
				const { workspaceId } = operator(ctx);
				await endHandovers(workspaceId, (handover) =>
					isRequestOf(event.data.interactionId, handover),
				);
			} catch {
				// request_takeover clears it when the Bot resumes.
			}
		},
	},
});
