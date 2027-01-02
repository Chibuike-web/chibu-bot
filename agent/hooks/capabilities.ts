import { call, deliveries } from "eve/events";
import { defineHook } from "eve/hooks";

import { textOfParts } from "../lib/events";
import { operator } from "../lib/session";
import { chargeUsage } from "../lib/spend";
import { classify, turnCapabilities } from "../lib/turn-tools";

export default defineHook({
	events: {
		"call.settled"(event, ctx) {
			const name = call(ctx.view, event.data.callId)?.name ?? "";
			if (name !== "browse" && !name.startsWith("page_")) return;
			turnCapabilities.update((groups) => ({ ...groups, browser: true }));
		},
		async "turn.started"(event, ctx) {
			if (ctx.session.parent) return;
			const { turnId, follows } = event.data;
			const { workspaceId } = operator(ctx);
			const decision = await ctx.memo(["capabilities", turnId], () => {
				const previous =
					follows === null
						? ""
						: deliveries(ctx.view, { turnId: follows })
								.map((delivery) => textOfParts(delivery.parts))
								.join("\n");
				return classify(workspaceId, textOfParts(ctx.turn?.input), previous);
			});
			turnCapabilities.update(() => decision.groups);
			if (decision.usage) {
				await chargeUsage(workspaceId, "hq", decision.usage, {
					costReported: false,
					id: ctx.occurrence.idempotencyKey,
				}).catch(() => undefined);
			}
		},
	},
});
