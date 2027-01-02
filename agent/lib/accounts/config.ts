import { accountSettingsSchema } from "./schemas";

export const accountsEnabled = (): boolean => process.env.BOT_ACCOUNTS === "on";

export const accountConfig = () => accountSettingsSchema.parse(process.env);
