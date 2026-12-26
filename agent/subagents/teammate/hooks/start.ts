import { defineHook } from "eve/hooks";
import type { ToolContext } from "eve/tools";

import { textOfParts } from "../../../lib/events";
import { describeRunRefusal } from "../../../lib/jobs";
import { startRun } from "../tools/job_brief";

export default defineHook({
	events: {
		async "turn.started"(_event, ctx) {
			// Reads the lines `renderBrief` writes: change them together, or no run starts. A follow-up turn has none.
			const ids = /^## Job\nid: (\S+)\nrun token: (\S+)$/m.exec(textOfParts(ctx.turn?.input));
			const jobId = ids?.[1];
			const runToken = ids?.[2];
			if (jobId === undefined || runToken === undefined) return;
			// Never catch an error here: a Bot whose run did not start would work uncounted and unfenced. It fails the turn.
			const run = await startRun(
				{ ...ctx, abortSignal: ctx.occurrence.abortSignal } as unknown as ToolContext,
				jobId,
				runToken,
			);
			if (!run.ok) ctx.cancel(describeRunRefusal(run.reason, jobId));
		},
	},
});
