import { call } from "eve/events";
import { defineHook } from "eve/hooks";

import { record } from "../../../lib/activity";
import { HQ_BOT_ID } from "../../../lib/bot-record";
import { sessionBinding } from "../../../lib/computer/screens";
import { listConnectors } from "../../../lib/connectors";
import { getJob } from "../../../lib/jobs";
import { addToLibrary, createdPages, createsPage, type LibraryPage } from "../../../lib/library";
import { operator } from "../../../lib/session";

/** The page is already made by the time this runs, so a failure here must never fail the turn. */
export default defineHook({
	events: {
		async "call.settled"(event, ctx) {
			const { callId, outcome, output } = event.data;
			const settled = call(ctx.view, callId);
			if (outcome !== "completed" || settled === undefined || !createsPage(settled.name)) return;
			try {
				const { workspaceId, botId } = operator(ctx);
				const connectors = await listConnectors(workspaceId);
				const app = connectors.find((entry) => settled.name.startsWith(`${entry.name}__`));
				if (app === undefined) return;
				const made = createdPages(settled.input, output, app.label);
				if (made.length === 0) return;

				const binding = await sessionBinding(workspaceId, ctx.session.id);
				const jobId = binding?.jobId ?? null;
				const job = jobId === null ? null : await getJob(workspaceId, jobId);
				const owner = binding?.botId ?? botId ?? HQ_BOT_ID;
				const pages = made.map(({ name, url }, index): LibraryPage => ({
					kind: "page",
					id: `${callId}-${index}`,
					name,
					url,
					app: { label: app.label, catalog: app.catalog, url: app.url },
					job: job?.title ?? null,
					at: ctx.now.toISOString(),
				}));
				await addToLibrary(workspaceId, owner, pages);
				for (const page of pages) {
					await record({
						workspaceId,
						kind: "job.artifact",
						botId: owner,
						jobId,
						text: `Created "${page.name}" in ${app.label}.`,
					});
				}
			} catch (error) {
				console.error("[bot] a page was not added to the Library:", error);
			}
		},
	},
});
