import type { ToolContext } from "eve/tools";

import { accountWorkspace } from "../accounts/config";
import { operator } from "../session";

export function requireTeamComputer<C extends ToolContext>(ctx: C): C {
	if (accountWorkspace(operator(ctx).workspaceId)) {
		throw new Error("The shared computer is unavailable in account workspaces.");
	}
	return ctx;
}

export function teamSandbox(ctx: ToolContext) {
	return requireTeamComputer(ctx).getSandbox();
}
