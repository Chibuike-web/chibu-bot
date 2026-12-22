import { turnCapabilities } from "../lib/turn-tools";
import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { cancelJobRun, describeInterruption } from "../lib/cancel";
import { stopRunCommands } from "../lib/computer/shell";
import { operator } from "../lib/session";

/**
 * Cancels a job from a thread, through the same `cancelJobRun` the console
 * uses. The cancel lands in one write, after which every job write and guarded
 * action the bot tries is refused, and the bot's session, which a tool has no
 * handle on, makes no further model call (see `lib/stops.ts`), which also ends
 * its `run_job` run. The note says exactly what
 * happened rather than promising more.
 */
const tool = defineTool({
	description:
		"Stop a job and, if it repeats, stop the repetition. Work already delivered is not undone, and a finished job cannot be cancelled. Cancelling twice is harmless.",
	inputSchema: z.object({ jobId: z.string() }),
	label: { start: ({ jobId }) => `Cancel ${jobId}` },
	async execute({ jobId }, ctx) {
		const who = operator(ctx);
		const cancelled = await cancelJobRun(who.workspaceId, jobId, { stopCommands: stopRunCommands });
		if (!cancelled.ok) return { cancelled: false as const, reason: cancelled.reason };
		return {
			cancelled: true as const,
			job: { id: cancelled.job.id, title: cancelled.job.title, status: cancelled.job.status },
			...(cancelled.alreadyCancelled ? { alreadyCancelled: true as const } : {}),
			interruption: cancelled.interruption,
			note:
				cancelled.wasRunning || cancelled.session !== null
					? `The job is cancelled and nothing more starts for it. ${describeInterruption(cancelled)} Do not cancel the task underneath.`
					: undefined,
		};
	},
});

export default defineDynamic(() =>
	turnCapabilities.get().jobs ? tool : { ...tool, deferred: true },
);
