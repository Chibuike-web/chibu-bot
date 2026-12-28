import { defineDynamic } from "eve/connections";

import { connectorConnection } from "../lib/connector-connection";
import { listConnectors } from "../lib/connectors";
import { perTurnAndConnect } from "../lib/dynamic";
import { guardChat } from "../lib/run-guard";
import { operator } from "../lib/session";

/**
 * The team's connectors, for HQ: the same tools a Bot at work has, asking a
 * person first by the same gate (see the teammate's connections). A chat, and a
 * copy of HQ it starts with `agent`, runs no job, so only a paused Bot's is refused.
 *
 * Read again every turn, so settings changed on the Connectors page reach a
 * running conversation; every call is
 * also checked against the live record (see `connector-connection.ts`).
 */
async function resolve(
	ctx: Parameters<typeof operator>[0] & Parameters<typeof perTurnAndConnect>[0],
) {
	const { workspaceId } = operator(ctx);
	// Read once a turn and after `connect_app`: the records are kept with the session, sealed as they are stored.
	const entries = (await perTurnAndConnect(ctx, () => listConnectors(workspaceId)))
		.map(
			(connector) =>
				[connector.name, connectorConnection(connector, { checkCaller: guardChat })] as const,
		)
		.filter(
			(entry): entry is readonly [string, NonNullable<(typeof entry)[1]>] => entry[1] !== null,
		);
	return entries.length === 0 ? null : Object.fromEntries(entries);
}

export default defineDynamic((ctx) => resolve(ctx));
