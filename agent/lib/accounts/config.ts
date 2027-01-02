import { accountSettingsSchema } from "./schemas";

export const accountsEnabled = (): boolean => process.env.BOT_ACCOUNTS === "on";

/** Whether a workspace belongs to a signed-in account, rather than being the server's own. */
export const accountWorkspace = (workspaceId: string): boolean =>
	accountsEnabled() && workspaceId !== (process.env.BOT_DEFAULT_WORKSPACE ?? "default");

export const accountConfig = () => accountSettingsSchema.parse(process.env);
