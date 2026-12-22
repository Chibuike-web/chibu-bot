import { deliveries } from "eve/events";
import { defineHook } from "eve/hooks";

import { textOfParts } from "../lib/events";
import { operator } from "../lib/session";
import { chargeUsage } from "../lib/spend";
import { classify, turnCapabilities } from "../lib/turn-tools";

export default defineHook({
	events: {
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
				return classify(textOfParts(ctx.turn?.input), previous);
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
