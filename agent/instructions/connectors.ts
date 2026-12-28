import { defineDynamic, defineInstructions } from "eve/instructions";

import { listConnectors } from "../lib/connectors";
import { perTurnAndConnect } from "../lib/dynamic";
import { operator } from "../lib/session";

/**
 * The connectors the team connected. HQ has to know they exist, or it tells the
 * operator a service is missing. Resolved per turn so a connector added or
 * switched off lands at once.
 */
export default defineDynamic(async (ctx) => {
	const content = await perTurnAndConnect(ctx, async () => {
		const { workspaceId } = operator(ctx);
		const connectors = (await listConnectors(workspaceId)).filter((connector) => connector.enabled);
		if (connectors.length === 0) return null;
		return [
			"## Connectors",
			"",
			"The team connected these services, for you and every Bot. Find their tools with `eve__search` and call them with `eve__tool`. Some ask the operator before they change anything: wait for the answer.",
			"",
			...connectors.map(
				(connector) => `- ${connector.label} (\`${connector.name}\`): ${connector.description}`,
			),
			"",
			"A lookup one of them answers in a call or two, answer yourself, right away: open issues, recent commits, a page's contents, a status. Do not ask which account or repository first: list what the connector can see and pick the obvious one, or ask only when several fit. Use a connector rather than the browser when one covers what you need, and name it in the brief when a Bot does the work. Never tell the operator a listed service is unavailable.",
		].join("\n");
	});
	return content === null ? null : defineInstructions({ content });
});
