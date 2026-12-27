import { deliveries } from "eve/events";
import { defineHook } from "eve/hooks";

import { dueMessage } from "../lib/dispatch";
import { textOfParts } from "../lib/events";
import { getJob } from "../lib/jobs";
import { DUE_JOB_MESSAGE } from "../lib/rooms";
import { operator } from "../lib/session";

export default defineHook({
	events: {
		async "turn.settled"(event, ctx) {
			if (ctx.session.parent !== undefined || event.data.outcome !== "completed") return;
			const { workspaceId } = operator(ctx);
			for (const { source, parts } of deliveries(ctx.view, { turnId: event.data.turnId })) {
				// Never answer a hook's own message: a Bot that keeps ignoring the job would loop forever.
				if (source !== undefined && "hook" in source) continue;
				const jobId = DUE_JOB_MESSAGE.exec(textOfParts(parts))?.[1];
				if (jobId === undefined) continue;
				const job = await getJob(workspaceId, jobId).catch(() => null);
				if (job?.status !== "dispatched") continue;
				ctx.continue(dueMessage(job));
				return;
			}
		},
	},
});
