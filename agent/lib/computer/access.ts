import type { ToolContext } from "eve/tools";

import { accountsEnabled } from "../accounts/config";
import { operator } from "../session";

export function requireTeamComputer<C extends ToolContext>(ctx: C): C {
	if (
		accountsEnabled() &&
		operator(ctx).workspaceId !== (process.env.BOT_DEFAULT_WORKSPACE ?? "default")
	) {
		throw new Error("The shared computer is unavailable in account workspaces.");
	}
	return ctx;
}

export function teamSandbox(ctx: ToolContext) {
	return requireTeamComputer(ctx).getSandbox();
}
