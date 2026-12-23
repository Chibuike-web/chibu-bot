import { isTimezone } from "./schedule";
import { liveEnv } from "./settings/store";

/** The timezone a clock routine uses when nobody named one. */
export const defaultTimezone = (
	env: Readonly<Record<string, string | undefined>> = liveEnv(),
): string => {
	const named = env.BOT_TIMEZONE?.trim();
	if (named !== undefined && named !== "" && isTimezone(named)) return named;
	try {
		return new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
	} catch {
		return "UTC";
	}
};
